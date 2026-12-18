// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import AddForm from './AddForm';
import BatchScanPanel from './BatchScanPanel';

afterEach(() => {
  cleanup();
});

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW');
});

function renderPanel(props = {}) {
  return render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(BatchScanPanel, {
        people: ['共同', 'Oscar', '阿明'],
        rate: 0.0526,
        accountingCurrency: 'HKD',
        ...props,
      }),
    ),
  );
}

describe('BatchScanPanel', () => {
  it('renders scanning progress state (queued + scanning + ready + error) cleanly with no duplicate header title', () => {
    const items = [
      { id: 'q1', status: 'queued', fileName: 'receipt-1.jpg' },
      { id: 's1', status: 'scanning', fileName: 'receipt-2.jpg' },
      {
        id: 'r1',
        status: 'ready',
        fileName: 'receipt-3.jpg',
        draft: {
          store: 'ローソン 河口湖駅前店',
          originalAmount: 1680,
          currency: 'JPY',
          date: '2026-12-18',
          payer: 'Oscar',
          items: [{ name: '飯糰', price: 1680 }],
        },
      },
      {
        id: 'e1',
        status: 'error',
        fileName: 'receipt-4.jpg',
        error: '收據讀取失敗，請重試或手動輸入',
      },
    ];

    renderPanel({ items });

    const panel = screen.getByTestId('batch-scan-panel');
    expect(panel.querySelectorAll('h1')).toHaveLength(1);
    expect(panel.querySelector('h1').textContent).toBe('批量掃描');

    const summary = screen.getByTestId('batch-scan-summary');
    expect(summary.textContent).toContain('掃描中 2/4');

    const rows = screen.getAllByTestId('batch-scan-row');
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain('待掃描');
    expect(rows[1].textContent).toContain('辨識中');
    expect(rows[2].textContent).toContain('ローソン 河口湖駅前店');
    expect(rows[2].textContent).not.toContain('待確認');
    expect(rows[3].textContent).toContain('失敗');
    expect(rows[3].textContent).toContain('收據讀取失敗，請重試或手動輸入');
  });

  it('renders ready state with store, formatted amount, date/payer/item-count metadata, total summary, and 全部儲存 (N) count', () => {
    const items = [
      {
        id: 'r1',
        status: 'ready',
        fileName: 'lawson.jpg',
        draft: {
          store: 'ローソン 河口湖駅前店',
          originalAmount: 4280,
          currency: 'JPY',
          date: '2026-12-18',
          payer: 'Oscar',
          items: [
            { name: '炸雞塊', price: 280 },
            { name: '便當', price: 2000 },
            { name: '茶', price: 2000 },
          ],
        },
      },
      {
        id: 'r2',
        status: 'ready',
        edited: true,
        fileName: 'donki.jpg',
        formData: {
          store: 'ドン・キホーテ',
          amount: '8200',
          originalAmount: 8200,
          currency: 'JPY',
          date: '2026-12-18',
          payer: '共付',
          excludeFromSplit: true,
          items: [
            { name: '零食', price: 4200 },
            { name: '藥妝', price: 4000 },
          ],
        },
      },
    ];

    renderPanel({ items });

    const summary = screen.getByTestId('batch-scan-summary');
    expect(summary.textContent).toContain('已完成 2 張');

    const rows = screen.getAllByTestId('batch-scan-row');
    expect(rows[0].textContent).toContain('ローソン 河口湖駅前店');
    expect(rows[0].textContent).toContain('¥4,280');
    expect(rows[0].textContent).toContain('HK$225');
    expect(rows[0].textContent).toContain('12/18');
    expect(rows[0].textContent).toContain('Oscar');
    expect(rows[0].textContent).toContain('3項');

    expect(rows[1].textContent).toContain('ドン・キホーテ');
    expect(rows[1].textContent).toContain('¥8,200');
    expect(rows[1].textContent).toContain('已調整');
    expect(rows[1].textContent).toContain('12/18');
    expect(rows[1].textContent).toContain('共付');
    expect(rows[1].textContent).toContain('2項');
    expect(rows[1].textContent).toContain('不用分帳');

    const total = screen.getByTestId('batch-scan-total');
    expect(total.textContent).toContain('共 ¥12,480 ≈ HK$656');

    const saveAllBtn = screen.getByTestId('batch-scan-save-all');
    expect(saveAllBtn.disabled).toBe(false);
    expect(saveAllBtn.textContent).toContain('全部儲存 (2)');
  });

  it('calls onInspect(id) when tapping a ready row', () => {
    const onInspect = vi.fn();
    const items = [
      {
        id: 'ready-42',
        status: 'ready',
        fileName: 'receipt.jpg',
        draft: {
          store: 'セブンイレブン',
          originalAmount: 950,
          currency: 'JPY',
          date: '2026-12-18',
        },
      },
    ];

    renderPanel({ items, onInspect });

    fireEvent.click(screen.getByTestId('batch-scan-inspect'));
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith('ready-42');
  });

  it('calls onRetry(id) on error row retry and onRemove(id) on remove button', () => {
    const onRetry = vi.fn();
    const onRemove = vi.fn();
    const items = [
      {
        id: 'err-1',
        status: 'error',
        fileName: 'bad.jpg',
        error: 'AI 掃描逾時，請重試或手動輸入',
      },
      {
        id: 'ready-1',
        status: 'ready',
        fileName: 'good.jpg',
        draft: {
          store: '松屋',
          originalAmount: 680,
          currency: 'JPY',
        },
      },
    ];

    renderPanel({ items, onRetry, onRemove });

    const summary = screen.getByTestId('batch-scan-summary');
    expect(summary.textContent).toContain('1 成功 · 1 失敗');

    fireEvent.click(screen.getByTestId('batch-scan-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith('err-1');

    const removeButtons = screen.getAllByTestId('batch-scan-remove');
    expect(removeButtons).toHaveLength(2);
    fireEvent.click(removeButtons[0]);
    expect(onRemove).toHaveBeenCalledWith('err-1');
    fireEvent.click(removeButtons[1]);
    expect(onRemove).toHaveBeenCalledWith('ready-1');
  });

  it('shows 已儲存 on saved items, omits remove/inspect actions for them, and excludes them from 全部儲存 (N)', () => {
    const items = [
      {
        id: 'saved-1',
        status: 'saved',
        savedExpenseId: 'exp-101',
        fileName: 'saved.jpg',
        draft: {
          store: '一蘭拉麵',
          originalAmount: 1480,
          currency: 'JPY',
          date: '2026-12-18',
        },
      },
      {
        id: 'ready-2',
        status: 'ready',
        fileName: 'ready.jpg',
        draft: {
          store: '全家便利店',
          originalAmount: 620,
          currency: 'JPY',
          date: '2026-12-18',
        },
      },
    ];

    renderPanel({ items });

    const summary = screen.getByTestId('batch-scan-summary');
    expect(summary.textContent).toContain('待儲存 1 · 已儲存 1');

    const rows = screen.getAllByTestId('batch-scan-row');
    expect(rows[0].textContent).toContain('已儲存');
    expect(within(rows[0]).queryByTestId('batch-scan-inspect')).toBeNull();
    expect(within(rows[0]).queryByTestId('batch-scan-remove')).toBeNull();

    expect(within(rows[1]).getByTestId('batch-scan-inspect')).toBeTruthy();
    expect(within(rows[1]).getByTestId('batch-scan-remove')).toBeTruthy();

    const saveAllBtn = screen.getByTestId('batch-scan-save-all');
    expect(saveAllBtn.textContent).toContain('全部儲存 (1)');
  });

  it('calls onAddMore when tapping + 再加收據, calls onSaveAll when tapping 全部儲存, and calls onCancel on back', () => {
    const onAddMore = vi.fn();
    const onSaveAll = vi.fn();
    const onCancel = vi.fn();
    const items = [
      {
        id: 'ready-1',
        status: 'ready',
        fileName: 'a.jpg',
        draft: {
          store: '鳥貴族',
          originalAmount: 3200,
          currency: 'JPY',
        },
      },
    ];

    renderPanel({ items, onAddMore, onSaveAll, onCancel });

    const addMoreBtn = screen.getByTestId('batch-scan-add-more');
    expect(addMoreBtn.textContent).toContain('+ 再加收據');
    fireEvent.click(addMoreBtn);
    expect(onAddMore).toHaveBeenCalledTimes(1);

    const saveAllBtn = screen.getByTestId('batch-scan-save-all');
    expect(saveAllBtn.textContent).toContain('全部儲存 (1)');
    fireEvent.click(saveAllBtn);
    expect(onSaveAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('batch-scan-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders compact batch-edit header (批量第 X/Y 張 + 確認收據) and side-by-side 暫存返回 / 儲存這張 buttons in AddForm', () => {
    const onBackToBatch = vi.fn();
    const onStageAndBack = vi.fn();
    const onSave = vi.fn();

    render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(AddForm, {
          defaultDate: '2026-12-18',
          people: ['共同', 'Oscar', '阿明'],
          scanDraft: {
            store: 'ローソン',
            originalAmount: 1680,
            currency: 'JPY',
            date: '2026-12-18',
          },
          batchContext: {
            index: 2,
            total: 4,
            fileName: 'lawson.jpg',
            onBackToBatch,
            onStageAndBack,
          },
          onCancel: () => {},
          onSave,
        }),
      ),
    );

    expect(screen.getByTestId('form-batch-eyebrow').textContent).toBe('批量第 2/4 張');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('確認收據');

    const stageBtn = screen.getByTestId('form-batch-stage');
    const saveBtn = screen.getByTestId('form-save');
    expect(stageBtn.textContent).toBe('暫存返回');
    expect(saveBtn.textContent).toContain('儲存這張');

    fireEvent.click(stageBtn);
    expect(onStageAndBack).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('back'));
    expect(onBackToBatch).toHaveBeenCalledTimes(1);
  });
});
