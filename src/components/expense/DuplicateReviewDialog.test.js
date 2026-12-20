// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../../i18n';
import DuplicateReviewDialog from './DuplicateReviewDialog';

afterEach(() => {
  cleanup();
});
const old = { id: 1, date: '2026年10月18日', store: '羅森', items: [{}], originalAmount: 1080, currency: 'JPY', editedAt: 1 };
const fresh = { id: 10, date: '2026年10月18日', store: '羅森', items: [{}], originalAmount: 1080, currency: 'JPY' };

describe('DuplicateReviewDialog (initial render)', () => {
  it('shows zh-TW copy, skip pre-selected, replace not selected', async () => {
    await i18n.changeLanguage('zh-TW');
    const html = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(DuplicateReviewDialog, {
        open: true, conflicts: [{ record: fresh, matchId: 1, level: 'strong' }], existing: [old],
        onConfirm() {}, onClose() {},
      })));
    expect(html).toContain('發現可能重複的單據');
    expect(html).toContain('取代舊記錄');
    expect(html).toContain('兩筆都保留');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-choice="skip"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*data-choice="replace"/);
    expect(html).toContain('曾被你編輯');
    // c7395ce painted data-review-step="confirm" and 「0 筆舊記錄會被移除」
    // on first open when existing[0].editedAt was set (choose step absent).
    expect(html).toContain('data-review-step="choose"');
    expect(html).not.toContain('data-review-step="confirm"');
    expect(html).not.toContain('確定取代舊記錄？');
    expect(html).not.toContain('0 筆舊記錄會被移除');
  });
  it('BUG-DUP-2: edited existing record renders the choose step, not confirm', async () => {
    await i18n.changeLanguage('zh-TW');
    const html = renderToString(createElement(I18nextProvider, { i18n },
      createElement(DuplicateReviewDialog, {
        open: true,
        conflicts: [{ record: fresh, matchId: old.id, level: 'strong' }],
        existing: [{ ...old, editedAt: 1, userEditedPricing: true }],
        onConfirm() {},
        onClose() {},
      })));
    expect(html).toContain('data-review-step="choose"');
    expect(html).not.toContain('data-review-step="confirm"');
    expect(html).not.toContain('0 筆舊記錄會被移除');
  });
  it('renders nothing when closed', () => {
    const html = renderToStaticMarkup(createElement(DuplicateReviewDialog, { open: false, conflicts: [], existing: [] }));
    expect(html).toBe('');
  });
  it('wraps body and closeNote paragraphs and truncates per-conflict summary lines with title in English', async () => {
    const longStore = 'Don Quijote Mega Store Shinjuku Kabukicho Flagship Branch';
    const longOld = { ...old, store: longStore };
    const longFresh = { ...fresh, store: longStore };
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(DuplicateReviewDialog, {
        open: true,
        conflicts: [{ record: longFresh, matchId: longOld.id, level: 'strong' }],
        existing: [longOld],
        onConfirm() {},
        onClose() {},
      })));
    expect(html).toContain('<h2 class="min-w-0 truncate text-xl font-normal text-ink">Possible duplicate receipts found</h2>');
    expect(html).toContain('<p class="text-xs text-ink-soft">');
    expect(html).toContain('<p class="text-xs text-ink-muted">Closing or cancelling will not save');
    expect(html).toContain(`class="min-w-0 truncate" title="Existing ${longStore}`);
    expect(html).toContain(`class="min-w-0 truncate" title="New scan ${longStore}`);
    expect(html).toContain('class="min-w-0 truncate text-mustard-ink" title="Same date, store, amount and item count"');
    await i18n.changeLanguage('zh-TW');
  });
});

function renderDialog(props) {
  return render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(DuplicateReviewDialog, {
        open: true,
        onConfirm() {},
        onClose() {},
        ...props,
      }),
    ),
  );
}

describe('DuplicateReviewDialog interactions', () => {
  it('step 2 Escape returns to step 1 without confirming or closing', async () => {
    await i18n.changeLanguage('zh-TW');
    const onConfirm = [];
    const onClose = [];
    renderDialog({
      conflicts: [{ record: fresh, matchId: 1, level: 'strong' }],
      existing: [old],
      onConfirm: (decisions) => onConfirm.push(decisions),
      onClose: () => onClose.push(true),
    });
    fireEvent.click(screen.getByRole('button', { name: '取代舊記錄' }));
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    expect(screen.getByText('確定取代舊記錄？')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText('發現可能重複的單據')).toBeTruthy();
    expect(screen.queryByText('確定取代舊記錄？')).toBeNull();
    expect(onConfirm).toEqual([]);
    expect(onClose).toEqual([]);
  });

  it('closing step 1 does not confirm decisions', async () => {
    await i18n.changeLanguage('zh-TW');
    const onConfirm = [];
    const onClose = [];
    renderDialog({
      conflicts: [{ record: fresh, matchId: 1, level: 'strong' }],
      existing: [old],
      onConfirm: (decisions) => onConfirm.push(decisions),
      onClose: () => onClose.push(true),
    });
    fireEvent.click(screen.getByRole('button', { name: '關閉且不儲存' }));
    expect(onClose).toEqual([true]);
    expect(onConfirm).toEqual([]);
    expect(screen.getByText('關閉或取消時，不會儲存可能重複的新記錄。')).toBeTruthy();
  });

  it('hash-forced conflicts default to keep and show the forced-scan hint', async () => {
    await i18n.changeLanguage('zh-TW');
    renderDialog({
      conflicts: [{ record: fresh, matchId: 1, level: 'strong', sourceHashForced: true }],
      existing: [old],
    });
    const keep = screen.getByRole('button', { name: '兩筆都保留' });
    expect(keep.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('你已選擇仍然掃描')).toBeTruthy();
  });

  it('labels same-batch matches as 同批已加入', async () => {
    await i18n.changeLanguage('zh-TW');
    renderDialog({
      conflicts: [{ record: { ...fresh, id: 11 }, matchId: 10, level: 'strong', matchScope: 'batch' }],
      existing: [{ ...fresh, id: 10 }],
    });
    expect(screen.getByText('同批已加入')).toBeTruthy();
  });

  it('two replace choices for the same matchId keep only one replace and count one old record', async () => {
    await i18n.changeLanguage('zh-TW');
    const second = { ...fresh, id: 11 };
    renderDialog({
      conflicts: [
        { record: fresh, matchId: 1, level: 'strong' },
        { record: second, matchId: 1, level: 'strong' },
      ],
      existing: [old],
    });
    expect(screen.getByText('同一筆舊記錄只能由一張新掃描取代，其餘會改為略過。')).toBeTruthy();
    const replaceButtons = screen.getAllByRole('button', { name: '取代舊記錄' });
    fireEvent.click(replaceButtons[0]);
    fireEvent.click(replaceButtons[1]);
    fireEvent.click(screen.getByRole('button', { name: '確認' }));
    expect(screen.getByText('取代後，1 筆舊記錄會被移除，並由新掃描的記錄取代。')).toBeTruthy();
    expect(screen.queryByText('取代後，2 筆舊記錄會被移除，並由新掃描的記錄取代。')).toBeNull();
  });
});
