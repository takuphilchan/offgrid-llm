// Narrow, opt-in patch for the digest-pinned whisper.cpp revision in engine.lock.
// Reuse only the first, identical encoder result from auto language detection.
// Decoder/beam policy, language probabilities and later audio windows are intact.
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const revision = 'language-encoder-reuse-v1';
const originalSHA256 = 'dc8b2b8f124544919117df55f2c0e946577a460eb9b53ae81daa426a6be61c63';
function transform(source) {
  const replacements = [
    ['#include <cstring>', '#include <cstring>\n#include <cstdlib>'],
    ['    // auto-detect language if not specified', `    // OffGrid ${revision}: only the owned CLI opts in. No cross-request cache.
    const char * reuse_env = std::getenv("OFFGRID_WHISPER_REUSE_LANGUAGE_ENCODER");
    const bool reuse_enabled = reuse_env && strcmp(reuse_env, "1") == 0;
    const int detected_audio_ctx = state->exp_n_audio_ctx;
    bool detected_encoder = false;

    // auto-detect language if not specified`],
    ['        state->lang_id = lang_id;\n        params.language = whisper_lang_str(lang_id);', `        detected_encoder = reuse_enabled && n_samples > 0 && detected_audio_ctx == 0 && params.audio_ctx == 0;
        state->lang_id = lang_id;
        params.language = whisper_lang_str(lang_id);`],
    [`        // encode audio features starting at offset seek
        if (!whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {`, `        // The language detector already encoded this exact first window. The
        // callback above still runs; preserve cancellation before using its data.
        const bool reuse_encoder = detected_encoder && seek == 0 && state->exp_n_audio_ctx == detected_audio_ctx;
        detected_encoder = false;
        if (reuse_encoder && params.abort_callback && params.abort_callback(params.abort_callback_user_data)) {
            return -6;
        }
        // encode audio features starting at offset seek
        if (!reuse_encoder && !whisper_encode_internal(*ctx, *state, seek, params.n_threads, params.abort_callback, params.abort_callback_user_data)) {`],
  ];
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) throw Error('Whisper patch source changed or already patched');
    source = source.replace(before, after);
  }
  return source;
}
async function patch(root) {
  const file=path.join(root,'src/whisper.cpp'),bytes=await fs.readFile(file);
  if(createHash('sha256').update(bytes).digest('hex')!==originalSHA256) throw Error('Whisper patch requires the exact pinned unmodified source');
  const result=transform(bytes.toString('utf8'));
  await fs.writeFile(file,result);
  return createHash('sha256').update(result).digest('hex');
}
module.exports={patch,transform,revision,originalSHA256};
if(require.main===module)patch(process.argv[2]).then(sha=>console.log(sha)).catch(error=>{console.error(error.message);process.exitCode=1;});
