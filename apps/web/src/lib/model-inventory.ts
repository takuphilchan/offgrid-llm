// A receipt describes one request. Only the service inventory can tell which
// processes are still resident after a load or eviction.
export const modelInventory = new EventTarget();
export function refreshModelResidency() {
  modelInventory.dispatchEvent(new Event('change'));
}
