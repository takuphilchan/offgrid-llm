// Private inherited-pipe adapter for the pinned whisper.cpp runtime. No socket,
// temporary recording, or cross-request transcript history is retained.
#include "whisper.h"
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <string>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static constexpr uint32_t magic = 0x3157474f; // OGW1, little endian
static bool read_u32(uint32_t &v) {
    unsigned char b[4];
    if (fread(b, 1, 4, stdin) != 4) return false;
    v = uint32_t(b[0]) | uint32_t(b[1]) << 8 | uint32_t(b[2]) << 16 | uint32_t(b[3]) << 24;
    return true;
}
static void write_u32(uint32_t v) {
    unsigned char b[4] = {static_cast<unsigned char>(v), static_cast<unsigned char>(v >> 8), static_cast<unsigned char>(v >> 16), static_cast<unsigned char>(v >> 24)};
    fwrite(b, 1, 4, stdout);
}
static bool read_string(std::string &s, uint32_t size) {
    s.resize(size);
    return fread(s.data(), 1, size, stdin) == size;
}
static void write_string(const std::string &s) { fwrite(s.data(), 1, s.size(), stdout); }
static uint32_t word(const std::string &s, size_t at) {
    return uint32_t(uint8_t(s[at])) | uint32_t(uint8_t(s[at+1])) << 8 | uint32_t(uint8_t(s[at+2])) << 16 | uint32_t(uint8_t(s[at+3])) << 24;
}

int main(int argc, char **argv) {
    if (argc == 2 && std::string(argv[1]) == "--help") {
        fprintf(stdout, "OffGrid private Whisper pipe worker v1\n");
        return 0;
    }
    if (argc != 3) return 2;
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    const int threads = std::max(1, std::min(8, std::atoi(argv[2])));
    auto cp = whisper_context_default_params();
    cp.use_gpu = false;
    auto *ctx = whisper_init_from_file_with_params_no_state(argv[1], cp);
    if (!ctx) return 3;
    uint32_t header;
    while (read_u32(header)) {
        uint32_t language_size, prompt_size, audio_size;
        if (header != magic || !read_u32(language_size) || !read_u32(prompt_size) || !read_u32(audio_size)
            || language_size > 32 || prompt_size > 16384 || audio_size < 44 || audio_size > 32*1024*1024) break;
        std::string language, prompt, audio;
        if (!read_string(language, language_size) || !read_string(prompt, prompt_size) || !read_string(audio, audio_size)) break;
        if (language.empty()) language = "auto";
        if (language != "auto" && whisper_lang_id(language.c_str()) < 0) break;
        // The browser emits this bounded 16 kHz mono PCM16 WAV layout. Other
        // uploaded formats keep the existing CLI conversion path in the host.
        if (audio.compare(0, 4, "RIFF") || audio.compare(8, 8, "WAVEfmt ") || word(audio,16)!=16
            || word(audio,20)!=0x00010001 || word(audio,24)!=16000 || word(audio,32)!=0x00100002
            || audio.compare(36,4,"data") || word(audio,40)!=audio.size()-44 || (audio.size()-44)%2) break;
        std::vector<float> pcm;
        pcm.reserve((audio.size()-44)/2);
        for (size_t i=44; i<audio.size(); i+=2) {
            const auto sample = static_cast<int16_t>(uint16_t(uint8_t(audio[i])) | uint16_t(uint8_t(audio[i+1])) << 8);
            pcm.push_back(float(sample)/32768.0f);
        }
        if (pcm.empty()) break;
        auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
        const auto beam = whisper_full_default_params(WHISPER_SAMPLING_BEAM_SEARCH);
        // Match the pinned CLI's default decoding and fallback policy.
        params.beam_search.beam_size = beam.beam_search.beam_size;
        if (params.beam_search.beam_size > 1) params.strategy = WHISPER_SAMPLING_BEAM_SEARCH;
        params.n_threads = threads;
        params.language = language.c_str();
        params.initial_prompt = prompt.c_str();
        params.no_context = true;
        params.suppress_nst = false;
        params.print_realtime = false;
        params.print_progress = false;
        params.print_timestamps = false;
        params.print_special = false;
        // Retain weights, but give each utterance fresh decoder/encoder state.
        // This matches independent CLI calls and prevents prior-audio state
        // from changing recognition on the next request.
        std::unique_ptr<whisper_state, decltype(&whisper_free_state)> state(whisper_init_state(ctx),whisper_free_state);
        if (!state || whisper_full_with_state(ctx, state.get(), params, pcm.data(), static_cast<int>(pcm.size())) != 0) break;
        const auto count = whisper_full_n_segments_from_state(state.get());
        const std::string detected = whisper_lang_str(whisper_full_lang_id_from_state(state.get()));
        write_u32(magic);
        write_u32(static_cast<uint32_t>(detected.size()));
        write_u32(static_cast<uint32_t>(count));
        write_string(detected);
        for (int i = 0; i < count; ++i) {
            const std::string text = whisper_full_get_segment_text_from_state(state.get(), i);
            write_u32(static_cast<uint32_t>(whisper_full_get_segment_t0_from_state(state.get(), i) * 10));
            write_u32(static_cast<uint32_t>(whisper_full_get_segment_t1_from_state(state.get(), i) * 10));
            write_u32(static_cast<uint32_t>(text.size()));
            write_string(text);
        }
        if (fflush(stdout) != 0) break;
    }
    whisper_free(ctx);
    return 0;
}
