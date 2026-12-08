// Closed, versioned negotiation. This is not a permission or a claim that the
// selected application supports editing. Never forward unknown feature keys.
function nativeFeatures(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['native_documents','saved_document_reopen'].includes(key)) ||
      (Object.hasOwn(value,'saved_document_reopen') && (value.saved_document_reopen!==1||value.native_documents!==1)) ||
      (Object.hasOwn(value,'native_documents') && value.native_documents !== 1)) throw Error('computer_protocol_invalid');
  return Object.hasOwn(value,'native_documents') ? {native_documents:1,...(value.saved_document_reopen?{saved_document_reopen:1}:{})} : {};
}
function requestedNativeFeatures(identity, worker) {
  const supported = nativeFeatures(worker.features);
  if(worker.protocol!==3 || !identity.capabilities?.includes('native-saved-document-reopen-v1'))delete supported.saved_document_reopen;
  return identity.capabilities?.includes('native-document-negotiation-v1') ? supported : {};
}
function verifyNativeFeatures(proposed, accepted) {
  const expected=nativeFeatures(proposed),actual=nativeFeatures(accepted);
  if(expected.native_documents !== actual.native_documents || expected.saved_document_reopen!==actual.saved_document_reopen)throw Error('computer_protocol_invalid');
  return actual;
}
module.exports={nativeFeatures,requestedNativeFeatures,verifyNativeFeatures};
