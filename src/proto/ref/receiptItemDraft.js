/**
 * Form-owned receipt line drafts.
 * Price is the printed row amount. Quantity never multiplies it.
 * Untouched rows stay the same object. UI keys and dirty flags are not persisted.
 * A real canonical name edit clears nameEn/name_en only. originalName/original_name stay.
 */

import { readExplicitQuantity, readFiniteAmount } from './receiptItemsDisplay';

function hasOwn(item, key) {
  return Boolean(item) && Object.prototype.hasOwnProperty.call(item, key);
}

function safeId(value) {
  const text = String(value ?? 'items').replace(/[^A-Za-z0-9_-]/g, '-');
  return text || 'items';
}

function textField(text) {
  return { text, initial: text, dirty: false };
}

function suppliedAmount(item, keys) {
  if (!item || typeof item !== 'object') return null;
  for (const key of keys) {
    if (!hasOwn(item, key)) continue;
    const amount = readFiniteAmount(item[key]);
    if (amount !== null) return amount;
  }
  return null;
}

function priceText(item) {
  if (!hasOwn(item, 'price')) return '';
  const raw = item.price;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Object.is(raw, -0) ? '0' : String(raw);
  return '';
}

function quantityText(item) {
  const hasQuantity = hasOwn(item, 'quantity');
  const hasQty = hasOwn(item, 'qty');
  if (!hasQuantity && !hasQty) return null;
  const explicit = readExplicitQuantity(item);
  if (explicit !== null && hasQuantity && readFiniteAmount(item.quantity) !== null && readFiniteAmount(item.quantity) > 0) {
    return typeof item.quantity === 'string' ? item.quantity : String(item.quantity);
  }
  if (explicit !== null && hasQty) {
    return typeof item.qty === 'string' ? item.qty : String(item.qty);
  }
  const raw = hasQuantity ? item.quantity : item.qty;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  return '';
}

function rowFromSource(item, key) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return { key, kind: 'passthrough', raw: item ?? null, isNew: false };
  }
  const actual = suppliedAmount(item, ['priceActual', 'price_actual']);
  const quantity = quantityText(item);
  return {
    key,
    kind: 'edit',
    raw: item,
    isNew: false,
    fields: {
      name: textField(typeof item.name === 'string' ? item.name : ''),
      price: textField(priceText(item)),
      priceActual: { ...textField(actual === null ? '' : String(actual)), present: actual !== null },
      quantity: { ...textField(quantity === null ? '' : quantity), present: quantity !== null },
      assignedTo: textField(typeof item.assignedTo === 'string' ? item.assignedTo : ''),
    },
  };
}

export function createItemDrafts(items, identity = 'items') {
  const list = Array.isArray(items) ? items : [];
  const prefix = safeId(identity);
  return list.map((item, index) => rowFromSource(item, `${prefix}-base-${index}`));
}

export function createEmptyRowDraft(key) {
  return {
    key,
    kind: 'edit',
    raw: null,
    isNew: true,
    fields: {
      name: textField(''),
      price: textField(''),
      priceActual: { ...textField(''), present: false },
      quantity: { ...textField(''), present: false },
      assignedTo: textField(''),
    },
  };
}


export function normalizeBillAssignee(value) {
  const text = String(value ?? '').trim();
  return text || '共同';
}

/**
 * Stored item assignee -> the choice shown in the editor.
 * Blank follows the bill assignee. An explicit 共同 stays 共同 even when the bill names a person.
 */
export function itemAssigneeChoice(stored, billAssignedTo) {
  const text = String(stored ?? '').trim();
  return text || normalizeBillAssignee(billAssignedTo);
}

/**
 * Choice -> stored item assignee.
 * Same as the bill assignee is stored as blank, so the item keeps following the bill.
 * 共同 on a bill assigned to a person is stored explicitly.
 */
export function storedItemAssignee(choice, billAssignedTo) {
  const text = String(choice ?? '').trim();
  if (!text || text === normalizeBillAssignee(billAssignedTo)) return '';
  return text;
}

/**
 * Clear every line's stored assignee so each item follows the bill again.
 * Marks assignedTo dirty when the stored override actually changes, so commit
 * drops the assignedTo key instead of keeping the previous override.
 */
export function clearDraftAssignees(drafts) {
  const list = Array.isArray(drafts) ? drafts : [];
  return list.map((row) => {
    if (row?.kind === 'passthrough') {
      const raw = row.raw;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return row;
      if (!Object.prototype.hasOwnProperty.call(raw, 'assignedTo')) return row;
      const copy = { ...raw };
      delete copy.assignedTo;
      return { ...row, raw: copy };
    }
    if (row?.kind !== 'edit' || !row.fields?.assignedTo) return row;
    const current = row.fields.assignedTo;
    const initial = String(current.initial ?? '');
    const nextText = '';
    const dirty = nextText !== initial;
    if (String(current.text ?? '') === nextText && current.dirty === dirty) return row;
    return {
      ...row,
      fields: {
        ...row.fields,
        assignedTo: { ...current, text: nextText, dirty },
      },
    };
  });
}

export function withDraftAssignee(drafts, key, choice, billAssignedTo) {
  const stored = storedItemAssignee(choice, billAssignedTo);
  return drafts.map((row) => {
    if (row.key !== key || row.kind !== 'edit' || !row.fields?.assignedTo) return row;
    const current = row.fields.assignedTo;
    const initialChoice = itemAssigneeChoice(current.initial, billAssignedTo);
    const nextChoice = itemAssigneeChoice(stored, billAssignedTo);
    return {
      ...row,
      fields: {
        ...row.fields,
        assignedTo: { ...current, text: stored, dirty: nextChoice !== initialChoice },
      },
    };
  });
}

function applyAssignee(copy, field) {
  if (!field?.dirty) return;
  const text = String(field.text ?? '').trim();
  if (!text) delete copy.assignedTo;
  else copy.assignedTo = text;
}

export function withDraftField(drafts, key, field, text) {
  return drafts.map((row) => {
    if (row.key !== key || row.kind !== 'edit' || !row.fields?.[field]) return row;
    const current = row.fields[field];
    if (current.present === false) return row;
    return {
      ...row,
      fields: {
        ...row.fields,
        [field]: { ...current, text, dirty: text !== current.initial },
      },
    };
  });
}

export function withoutDraftRow(drafts, key) {
  return drafts.filter((row) => row.key !== key);
}

export function parseDraftAmount(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return { ok: false, reason: 'blank' };
  const value = readFiniteAmount(trimmed);
  if (value === null) return { ok: false, reason: 'invalid' };
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}

export function parseDraftQuantity(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return { ok: true, clear: true };
  const value = readFiniteAmount(trimmed);
  if (value === null || !(value > 0)) return { ok: false };
  return { ok: true, value };
}

function pushError(errors, key, field, code) {
  errors.push({ key, field, code });
}

function applyActual(copy, raw, field, errors, key) {
  if (!field?.present || !field.dirty) return true;
  if (field.text.trim() === '') {
    delete copy.priceActual;
    delete copy.price_actual;
    return true;
  }
  const parsed = parseDraftAmount(field.text);
  if (!parsed.ok) {
    pushError(errors, key, 'priceActual', 'actualInvalid');
    return false;
  }
  const hadCamel = hasOwn(raw, 'priceActual');
  const hadSnake = hasOwn(raw, 'price_actual');
  if (hadSnake && !hadCamel) {
    copy.price_actual = parsed.value;
    return true;
  }
  copy.priceActual = parsed.value;
  if (hadSnake) copy.price_actual = parsed.value;
  return true;
}

function applyQuantity(copy, raw, field, errors, key, isNew) {
  if (!field?.present) return true;
  const entered = field.text.trim() !== '';
  if (!field.dirty && !(isNew && entered)) return true;
  if (!entered) {
    if (!isNew) {
      delete copy.quantity;
      delete copy.qty;
    }
    return true;
  }
  const parsed = parseDraftQuantity(field.text);
  if (!parsed.ok) {
    pushError(errors, key, 'quantity', 'quantityInvalid');
    return false;
  }
  copy.quantity = parsed.value;
  delete copy.qty;
  return true;
}

function applyEditRow(row, errors) {
  const raw = row.raw && typeof row.raw === 'object' ? row.raw : {};
  const copy = row.isNew ? {} : { ...raw };
  let ok = true;
  const nameField = row.fields.name;
  const priceField = row.fields.price;
  const parsedPrice = parseDraftAmount(priceField.text);
  const hasPositivePrice = parsedPrice.ok && parsedPrice.value > 0;
  if (row.isNew || nameField.dirty) {
    if (nameField.text.trim() === '') {
      if (hasPositivePrice) {
        copy.name = '細項';
        delete copy.nameEn;
        delete copy.name_en;
      } else {
        pushError(errors, row.key, 'name', 'nameRequired');
        ok = false;
      }
    } else {
      copy.name = nameField.text;
      const original = typeof raw.name === 'string' ? raw.name : '';
      if (nameField.text !== original) {
        delete copy.nameEn;
        delete copy.name_en;
      }
    }
  }
  if (row.isNew || priceField.dirty) {
    if (!parsedPrice.ok) {
      pushError(errors, row.key, 'price', parsedPrice.reason === 'blank' ? 'priceRequired' : 'priceInvalid');
      ok = false;
    } else {
      copy.price = parsedPrice.value;
    }
  }
  if (!applyActual(copy, raw, row.fields.priceActual, errors, row.key)) ok = false;
  if (!applyQuantity(copy, raw, row.fields.quantity, errors, row.key, row.isNew)) ok = false;
  applyAssignee(copy, row.fields.assignedTo);
  return ok ? copy : null;
}

function rowDirty(row) {
  if (row.isNew) return true;
  if (!row.fields) return false;
  return Object.values(row.fields).some((field) => field?.dirty);
}

export function commitItemDrafts(drafts, { sourceCount = Array.isArray(drafts) ? drafts.length : 0 } = {}) {
  const list = Array.isArray(drafts) ? drafts : [];
  const dirty = list.some(rowDirty) || list.length !== sourceCount;
  if (!dirty) return { ok: true, dirty: false, items: null, errors: [] };
  const errors = [];
  const items = [];
  list.forEach((row) => {
    if (row.kind === 'passthrough') {
      items.push(row.raw);
      return;
    }
    if (!rowDirty(row)) {
      items.push(row.raw);
      return;
    }
    const next = applyEditRow(row, errors);
    if (next) items.push(next);
  });
  if (errors.length) return { ok: false, dirty: true, items: null, errors };
  return { ok: true, dirty: true, items, errors: [] };
}
