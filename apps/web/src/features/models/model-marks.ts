/** Display hints only. A badge never grants trust or changes the selected ID. */
export type ModelMarkHints = {
  id?: string; name?: string; repository?: string; architecture?: string; engine?: string;
  artifact_name?: string; artifact_organization?: string; owned_by?: string;
};

type Brand = { key: string; label: string; file: string; ink: boolean };
function brand(key: string, label: string, file: string, owners: string, family: RegExp, ink = false) {
  return { key, label, file, owners: owners.split('|'), family, ink };
}

// Named derivatives precede the families they borrow from (Nemotron/Llama,
// Hermes/Llama and DeepSeek distillations of Qwen, for example).
const brands = [
  brand('nvidia', 'NVIDIA', 'nvidia-color.svg', 'nvidia|nvidia ai', /\b(?:nemotron|nvidia|parakeet|canary (?=1b|qwen)|cosmos predict|cosmos transfer)(?=$|[0-9 ])/i),
  brand('deepseek', 'DeepSeek', 'deepseek-color.svg', 'deepseek-ai|deepseek', /\b(?:deepseek|deep seek)(?=$|[0-9 ])/i),
  brand('nousresearch', 'Nous Research', 'nousresearch.svg', 'nousresearch|nous research', /\b(?:(?:nous )?hermes|nous capybara)(?=$|[0-9 ])/i, true),
  brand('tinyllama', 'TinyLlama', 'tinyllama.png', 'tinyllama', /\b(?:tinyllama)(?=$|[0-9 ])/i),
  brand('llava', 'LLaVA', 'llava-color.svg', 'llava-hf|liuhaotian|lmms-lab', /\b(?:llava)(?=$|[0-9 ])/i),
  brand('dolphin', 'Cognitive Computations', 'dolphin.svg', 'cognitivecomputations|dphn', /\b(?:dolphin)(?=$|[0-9 ])/i, true),
  brand('arcee', 'Arcee AI', 'arcee-color.svg', 'arcee-ai|arcee ai', /\b(?:arcee|trinity (?:mini|large|nano))(?=$|[0-9 ])/i),
  brand('deepcogito', 'Deep Cogito', 'deepcogito-color.svg', 'deepcogito', /\b(?:cogito)(?=$|[0-9 ])/i),
  brand('perplexity', 'Perplexity', 'perplexity-color.svg', 'perplexity-ai', /\b(?:pplx|r1 1776|sonar (?:pro|reasoning))(?=$|[0-9 ])/i),
  brand('longcat', 'Meituan LongCat', 'longcat-color.svg', 'meituan-longcat', /\b(?:longcat)(?=$|[0-9 ])/i),
  brand('liquid', 'Liquid AI', 'liquid.svg', 'liquidai|liquid ai', /\b(?:lfm(?= *[0-9])|liquid lfm)(?=$|[0-9 ])/i, true),
  brand('moonshot', 'Moonshot AI', 'moonshot.svg', 'moonshotai|moonshot ai', /\b(?:kimi|moonshot)(?=$|[0-9 ])/i, true),
  brand('zai', 'Z.ai', 'zai.svg', 'zai-org|thudm|zhipuai|zhipu ai|z.ai', /\b(?:chatglm|glm(?= *[0-9])|cogvlm|cogvideo|codegeex)(?=$|[0-9 ])/i, true),
  brand('mistral', 'Mistral AI', 'mistral-color.svg', 'mistralai|mistral ai', /\b(?:mistral|mixtral|ministral|codestral|devstral|pixtral|voxtral|magistral|leanstral)(?=$|[0-9 ])/i),
  brand('ibm', 'IBM', 'ibm.svg', 'ibm-granite|ibm|ibm research', /\b(?:granite)(?=$|[0-9 ])/i, true),
  brand('smollm', 'Hugging Face', 'hugging-face.svg', 'huggingfacetb|huggingfaceh4|huggingface|hugging face', /\b(?:smollm|smolvlm|zephyr)(?=$|[0-9 ])/i),
  brand('baai', 'BAAI', 'baai.svg', 'baai|beijing academy of artificial intelligence', /\b(?:bge|bunny)(?=$|[0-9 ])/i, true),
  brand('nomic', 'Nomic AI', 'nomic.png', 'nomic-ai|nomic ai', /\b(?:nomic)(?=$|[0-9 ])/i),
  brand('sentence', 'Sentence Transformers', 'sentence.png', 'sentence-transformers', /\b(?:all minilm|paraphrase multilingual minilm|all mpnet)(?=$|[0-9 ])/i),
  brand('jina', 'Jina AI', 'jina.svg', 'jinaai|jina ai', /\b(?:jina)(?=$|[0-9 ])/i, true),
  brand('cohere', 'Cohere', 'cohere-color.svg', 'cohere|cohereforai|coherelabs|cohere labs', /\b(?:command (?:r|a)|aya (?:expanse|vision|23)|c4ai)(?=$|[0-9 ])/i),
  brand('ai2', 'Allen Institute for AI', 'ai2-color.svg', 'allenai|ai2', /\b(?:olmo|olmoe|molmo|tulu)(?=$|[0-9 ])/i),
  brand('tii', 'Technology Innovation Institute', 'tii-color.svg', 'tiiuae', /\b(?:falcon)(?=$|[0-9 ])/i),
  brand('minicpm', 'OpenBMB', 'minicpm.png', 'openbmb', /\b(?:minicpm|omnilmm)(?=$|[0-9 ])/i),
  brand('internlm', 'InternLM', 'internlm-color.svg', 'internlm|opengvlab', /\b(?:internlm|internvl)(?=$|[0-9 ])/i),
  brand('minimax', 'MiniMax', 'minimax-color.svg', 'minimaxai|minimax', /\b(?:minimax)(?=$|[0-9 ])/i),
  brand('stepfun', 'StepFun', 'stepfun-color.svg', 'stepfun-ai|stepfun', /\b(?:stepfun|step (?=[0-9]))(?=$|[0-9 ])/i),
  brand('hunyuan', 'Tencent', 'hunyuan-color.svg', 'tencent|tencent-hunyuan|tencent hunyuan', /\b(?:hunyuan)(?=$|[0-9 ])/i),
  brand('baidu', 'Baidu', 'baidu-color.svg', 'baidu|baidu paddlepaddle|paddlepaddle', /\b(?:ernie|paddleocr)(?=$|[0-9 ])/i),
  brand('bytedance', 'ByteDance', 'bytedance-color.svg', 'bytedance|bytedance-seed|bytedance seed', /\b(?:seed oss|seedream|seeddance|seedance|doubao)(?=$|[0-9 ])/i),
  brand('xiaomimimo', 'Xiaomi', 'xiaomimimo.svg', 'xiaomimimo|xiaomi', /\b(?:mimo)(?=$|[0-9 ])/i, true),
  brand('zeroone', '01.AI', 'zeroone-color.svg', '01-ai|01.ai', /\b(?:yi (?=[0-9]|coder|lightning|vl))(?=$|[0-9 ])/i),
  brand('qwen', 'Qwen', 'qwen.png', 'qwen|alibaba|alibaba-nlp|alibabacloud|qwen team', /\b(?:qwen(?= *[0-9]| vl\b| audio\b| coder\b| chat\b| embed\b)|qwq|qvq|tongyi)(?=$|[0-9 ])/i),
  brand('google', 'Google', 'google-color.svg', 'google|google-deepmind|deepmind|google deepmind', /\b(?:(?:shield|code|re|pal|tx)?gemma|gemini|flan t5|medgemma|embeddinggemma|functiongemma)(?=$|[0-9 ])/i),
  brand('meta', 'Meta', 'meta-color.svg', 'meta|meta-llama|facebook|facebookresearch|meta ai', /\b(?:(?:meta |code )?llama(?= *[0-9])|codellama|nllb|seamlessm4t|wav2vec2)(?=$|[0-9 ])/i),
  brand('microsoft', 'Microsoft', 'microsoft-color.svg', 'microsoft|microsoft research', /\b(?:phi(?= *[0-9]| sil))(?=$|[0-9 ])/i),
  brand('openai', 'OpenAI', 'openai.svg', 'openai', /\b(?:gpt oss|gpt [2345]|chatgpt|whisper|dall e)(?=$|[0-9 ])/i, true),
  brand('anthropic', 'Anthropic', 'anthropic.svg', 'anthropic', /\b(?:claude)(?=$|[0-9 ])/i, true),
  brand('xai', 'xAI', 'xai.svg', 'xai-org|xai|x.ai', /\b(?:grok)(?=$|[0-9 ])/i, true),
  brand('apple', 'Apple', 'apple.svg', 'apple|apple ml research', /\b(?:openelm|fastvlm|mobileclip)(?=$|[0-9 ])/i, true),
  brand('rhasspy', 'Piper', 'rhasspy.png', 'rhasspy|ohf-voice', /\b(?:piper)(?=$|[0-9 ])/i),
  brand('hexgrad', 'Hexgrad', 'hexgrad.png', 'hexgrad', /\b(?:kokoro)(?=$|[0-9 ])/i),
  brand('k2', 'k2-fsa', 'k2.png', 'k2-fsa', /\b(?:sherpa onnx|zipformer)(?=$|[0-9 ])/i),
  brand('coqui', 'Coqui', 'coqui-color.svg', 'coqui|coqui-ai', /\b(?:xtts|coqui)(?=$|[0-9 ])/i),
  brand('fishaudio', 'Fish Audio', 'fishaudio.svg', 'fishaudio', /\b(?:fish speech|openaudio)(?=$|[0-9 ])/i, true),
  brand('myshell', 'MyShell', 'myshell-color.svg', 'myshell-ai', /\b(?:openvoice|melo tts|melotts)(?=$|[0-9 ])/i),
  brand('ai21', 'AI21 Labs', 'ai21.svg', 'ai21labs', /\b(?:jamba)(?=$|[0-9 ])/i, true),
  brand('baichuan', 'Baichuan', 'baichuan-color.svg', 'baichuan-inc|baichuan', /\b(?:baichuan)(?=$|[0-9 ])/i),
  brand('rwkv', 'RWKV', 'rwkv-color.svg', 'rwkv|blinkdl', /\b(?:rwkv)(?=$|[0-9 ])/i),
  brand('huawei', 'Huawei', 'huawei-color.svg', 'huawei-noah|huawei-pangu|huawei', /\b(?:pangu)(?=$|[0-9 ])/i),
  brand('sensenova', 'SenseTime', 'sensenova-color.svg', 'sensetime|sensenova', /\b(?:sensenova)(?=$|[0-9 ])/i),
  brand('skywork', 'Skywork', 'skywork-color.svg', 'skywork', /\b(?:skywork)(?=$|[0-9 ])/i),
  brand('upstage', 'Upstage', 'upstage-color.svg', 'upstage', /\b(?:solar (?=[0-9]|pro|mini))(?=$|[0-9 ])/i),
  brand('lg', 'LG AI Research', 'lg-color.svg', 'lgairesearch', /\b(?:exaone)(?=$|[0-9 ])/i),
  brand('cerebras', 'Cerebras', 'cerebras-color.svg', 'cerebras', /\b(?:cerebras)(?=$|[0-9 ])/i),
  brand('snowflake', 'Snowflake', 'snowflake-color.svg', 'snowflake|snowflake-labs', /\b(?:snowflake arctic)(?=$|[0-9 ])/i),
  brand('briaai', 'Bria', 'briaai-color.svg', 'briaai', /\b(?:bria)(?=$|[0-9 ])/i),
  brand('bfl', 'Black Forest Labs', 'bfl.svg', 'black-forest-labs', /\b(?:flux)(?=$|[0-9 ])/i, true),
  brand('stability', 'Stability AI', 'stability-color.svg', 'stabilityai|stability ai', /\b(?:stable diffusion|stablelm|stable code|stable audio)(?=$|[0-9 ])/i),
  brand('aws', 'Amazon', 'aws-color.svg', 'amazon|amazon web services', /\b(?:amazon nova|amazon titan|chronos)(?=$|[0-9 ])/i),
  brand('sakana', 'Sakana AI', 'sakana-color.svg', 'sakanaai', /\b(?:sakanaai|sakana)(?=$|[0-9 ])/i),
  brand('reka', 'Reka AI', 'reka.svg', 'rekaai|reka-ai', /\b(?:reka)(?=$|[0-9 ])/i, true),
  brand('voyage', 'Voyage AI', 'voyage-color.svg', 'voyageai', /\b(?:voyage)(?=$|[0-9 ])/i),
  brand('together', 'Together AI', 'together-color.svg', 'togethercomputer|together ai', /\b(?:stripedhyena|redpajama)(?=$|[0-9 ])/i),
  brand('databricks', 'Databricks', 'dbrx-color.svg', 'databricks|mosaicml', /\b(?:dbrx|mpt (?=[0-9]))(?=$|[0-9 ])/i),
  brand('yandex', 'Yandex', 'yandex.svg', 'yandex|yandexgpt', /\b(?:yandexgpt)(?=$|[0-9 ])/i, true),
  brand('antgroup', 'Ant Group', 'antgroup-color.svg', 'inclusionai|antgroup', /\b(?:ling (?:lite|mini|plus|flash)|ring (?:lite|mini|flash))(?=$|[0-9 ])/i),
  brand('elevenlabs', 'ElevenLabs', 'elevenlabs.svg', 'elevenlabs', /\b(?:elevenlabs)(?=$|[0-9 ])/i, true),
  brand('assemblyai', 'AssemblyAI', 'assemblyai-color.svg', 'assemblyai', /\b(?:assemblyai)(?=$|[0-9 ])/i),
  brand('eleuther', 'EleutherAI', 'eleuther.png', 'eleutherai', /\b(?:pythia|gpt neox|gpt j)(?=$|[0-9 ])/i),
  brand('aisingapore', 'AI Singapore', 'aisingapore.png', 'aisingapore', /\b(?:sea lion|sealion)(?=$|[0-9 ])/i),
  brand('marin', 'Marin', 'marin.png', 'marin-community', /\b(?:marin)(?=$|[0-9 ])/i),
  brand('intfloat', 'intfloat', 'intfloat.png', 'intfloat', /\b(?:(?:multilingual )?e5 (?:small|base|large|mistral))(?=$|[0-9 ])/i),
];
const owners = new Map(brands.flatMap(b => b.owners.map(owner => [owner, b] as const)));
const hub: Brand = { key:'huggingface', label:'Hugging Face', file:'hugging-face.svg', ink:false };
const secondary = new Map<string, Brand>([
  ['ggml-org', {key:'ggml', label:'ggml-org', file:'ggml.png', ink:false}],
  ['unsloth', {key:'unsloth', label:'Unsloth', file:'unsloth.svg', ink:true}],
  ['ollama', {key:'ollama', label:'Ollama', file:'ollama.png', ink:false}],
  ['vllm', {key:'vllm', label:'vLLM', file:'vllm.png', ink:false}],
]);

function repositoryParts(value?: string) {
  const match = value?.trim().match(/^(?:https:\/\/(?:huggingface\.co|hf\.co)\/)?([\w.-]+)\/([\w.-]+)\/?$/i);
  return match && {owner:match[1].toLowerCase(), name:match[2]};
}

function modelWords(value?: string) {
  return (value ?? '').slice(0, 512).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

export function resolveModelMark(model: ModelMarkHints & {hub?: boolean}): {brand?: Brand; owner?: string} {
  if (model.hub) return {brand:hub};
  // Endpoint selectors contain a local alias and revision, not the model name.
  const id = model.id?.startsWith('endpoint:') ? '' : model.id;
  const repo = repositoryParts(model.repository) || repositoryParts(id);
  const declared = model.artifact_organization?.trim().toLowerCase();
  const owner = repo?.owner || model.owned_by?.trim().toLowerCase();
  const explicit = owners.get(declared ?? '') || owners.get(owner ?? '');
  if (explicit) return {brand:explicit};
  const words = [model.artifact_name, repo?.name, id?.split(/[\\/]/).pop(), model.name].map(modelWords).filter(Boolean);
  const named = brands.find(b => words.some(word => b.family.test(word)));
  if (named) return {brand:named};
  // Shared architectures such as llama and bert do not identify an originator.
  const arch = modelWords(model.architecture);
  const family = brands.find(b => b.family.test(arch));
  const fallback = secondary.get(owner ?? '') || secondary.get(model.engine ?? '');
  if (family || fallback) return {brand:family || fallback};
  const author = declared || owner;
  return author && !['local','offgrid','offgrid-llm','enrolled-endpoint','system'].includes(author) ? {owner:author} : {};
}
