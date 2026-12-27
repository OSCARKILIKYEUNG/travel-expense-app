/**
 * Unsaved add/edit form leave guard.
 * AddForm marks dirty and shows the confirm dialog; shells call requestLeave before navigating.
 */

let dirty = false;
let promptFn = null;
let pending = null;

export function setAddFormDirty(value) {
  dirty = Boolean(value);
}

export function isAddFormDirty() {
  return dirty;
}

export function setLeavePromptHandler(fn) {
  promptFn = typeof fn === 'function' ? fn : null;
}

export function allowLeave() {
  dirty = false;
  pending = null;
}

/** Returns true when navigation ran immediately. */
export function requestLeave(proceed) {
  const run = typeof proceed === 'function' ? proceed : () => {};
  if (!dirty) {
    run();
    return true;
  }
  pending = run;
  if (typeof promptFn === 'function') promptFn();
  return false;
}

export function confirmLeave() {
  dirty = false;
  const run = pending;
  pending = null;
  if (typeof run === 'function') run();
}

export function cancelLeave() {
  pending = null;
}
