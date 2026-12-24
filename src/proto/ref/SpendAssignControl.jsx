import { useTranslation } from 'react-i18next';
import '../../i18n';
import { spendAssignOptions, spendAssignUsesSelect } from './refShares';

function displayAssignee(name, t) {
  return name === '共同' ? t('expenseCard.shared') : name;
}

/**
 * Compact whole-bill spending owner control.
 * Distinct from payer: this only changes assignedTo / item spending, never who paid.
 */
export default function SpendAssignControl({
  people = ['共同'],
  selected = '',
  mixed = false,
  wholeBill = false,
  hasPendingDraft = false,
  onSelect,
  groupId,
  testIdPrefix = 'spend-assign',
  compact = false,
}) {
  const { t } = useTranslation();
  const options = spendAssignOptions(people);
  const useSelect = spendAssignUsesSelect(options);
  const label = t('notebook.expenseCard.spendAssignLabel');
  const visibleLabel = wholeBill
    ? t('notebook.expenseCard.wholeBillSpendAssignLabel')
    : label;
  const mixedLabel = t('notebook.receiptItems.splitSummaryLabel');
  const pressed = mixed ? '' : String(selected ?? '').trim() || '共同';

  const choose = (person) => {
    if (!mixed && !hasPendingDraft && person === pressed) return;
    onSelect?.(person);
  };

  const pillClass = (active, isNamed) =>
    `inline-flex ${
      compact ? 'min-h-9 px-2 py-1' : 'min-h-10 px-2 py-1'
    } min-w-0 max-w-[6.5rem] shrink items-center justify-center truncate whitespace-nowrap border-r border-ink-soft/30 font-hand text-xs transition-colors last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-route ${
      active
        ? isNamed
          ? 'bg-route font-bold text-paper'
          : 'bg-tape-navy font-bold text-paper'
        : isNamed
          ? 'bg-paper-shade/35 font-medium text-ink hover:bg-paper-shade'
          : 'bg-paper font-medium text-ink-soft hover:bg-paper-shade hover:text-ink'
    }`;

  return (
    <div
      className="flex min-w-0 max-w-full flex-nowrap items-center justify-between gap-2"
      data-testid={testIdPrefix}
    >
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        <span
          data-testid={`${testIdPrefix}-label`}
          className={`shrink-0 whitespace-nowrap font-hand font-bold text-ink-soft ${
            compact ? 'text-xs' : 'text-sm'
          }`}
        >
          {visibleLabel}
        </span>
        {mixed && (
          <span
            data-testid={`${testIdPrefix}-mixed`}
            className="inline-flex shrink-0 items-center whitespace-nowrap rounded-sm border border-ink-soft/30 bg-paper-shade/70 px-1.5 py-0 font-hand text-xs text-ink-muted"
          >
            {mixedLabel}
          </span>
        )}
      </div>
      {useSelect ? (
        <select
          id={groupId}
          data-testid={`${testIdPrefix}-select`}
          aria-label={label}
          value={mixed ? '' : pressed}
          onChange={(event) => {
            const next = event.target.value;
            if (next) choose(next);
          }}
          className={`box-border ${
            compact ? 'min-h-9' : 'min-h-10'
          } min-w-0 max-w-full truncate rounded-sm border border-ink-soft/55 bg-paper px-2.5 py-1 font-hand text-xs font-bold text-ink focus:outline-none focus:ring-2 focus:ring-route`}
        >
          {mixed && (
            <option value="" disabled>
              {mixedLabel}
            </option>
          )}
          {options.map((choice) => (
            <option key={choice} value={choice}>
              {displayAssignee(choice, t)}
            </option>
          ))}
        </select>
      ) : (
        <div
          id={groupId}
          role="group"
          aria-label={label}
          data-testid={`${testIdPrefix}-group`}
          className="inline-flex min-w-0 max-w-full items-center overflow-hidden rounded-sm border border-ink-soft/45 bg-paper"
        >
          {options.map((choice) => {
            const active = !mixed && pressed === choice;
            const isNamed = choice !== '共同';
            return (
              <button
                key={choice}
                type="button"
                data-testid={`${testIdPrefix}-${choice}`}
                data-assignee={choice}
                aria-pressed={active}
                onClick={() => choose(choice)}
                className={pillClass(active, isNamed)}
              >
                <span className="min-w-[1.25rem] whitespace-nowrap text-center">
                  {displayAssignee(choice, t)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
