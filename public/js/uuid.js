export function newUuid() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }
  var b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  var h = Array.prototype.map.call(b, function (x) {
    return (x + 0x100).toString(16).slice(1);
  }).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

// A uuid field keeps its value across visits, saved under the input's id. Only Generate and the
// buttons that use the uuid save it, so a value typed but never used is gone after a reload.
// localStorage throws when the browser blocks storage, and the field then simply starts with a
// new uuid every time.
export function loadUuid(input) {
  try {
    input.value = localStorage.getItem(input.id) || newUuid();
  } catch {
    input.value = newUuid();
  }
  // The first visit's new uuid is saved too, or every reload would bring another one.
  saveUuid(input);
}

export function saveUuid(input) {
  try {
    localStorage.setItem(input.id, input.value);
  } catch {}
}
