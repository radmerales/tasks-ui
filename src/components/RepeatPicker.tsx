import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Repeat, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import {
  normalizeRecurrence,
  recurrenceDescription,
  recurrenceEvery,
  recurrenceLabel,
  recurrenceUnit,
  recurrenceUnitLabel,
} from '../lib/recurrence';
import {
  MAX_RECURRENCE_INTERVAL,
  RECURRENCE_OPTIONS,
  RECURRENCE_UNITS,
  type Recurrence,
  type RecurrenceUnit,
} from '../types';

interface RepeatPickerProps {
  value: Recurrence | null;
  onChange: (value: Recurrence | null) => void;
  /** Field style for task details, compact chip style for quick add. */
  variant?: 'field' | 'compact';
  id?: string;
  quickAdd?: boolean;
  /** Prefix for the custom interval controls, e.g. "repeat" or "quick-add-repeat". */
  testIdBase: string;
  /** Prefix for the preset option rows, e.g. "repeat-option" or "quick-add-repeat". */
  optionPrefix: string;
  triggerTestId?: string;
}

interface RepeatOptionProps {
  label: string;
  icon: ReactNode;
  selected: boolean;
  testId: string;
  onClick: () => void;
}

function RepeatOption({ label, icon, selected, testId, onClick }: RepeatOptionProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      data-testid={testId}
      className="menu-item"
      onClick={onClick}
    >
      <span className="shrink-0 text-muted">{icon}</span>
      <span className="flex-1">{label}</span>
      {selected && <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />}
    </button>
  );
}

function clampEvery(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  if (parsed > MAX_RECURRENCE_INTERVAL) return MAX_RECURRENCE_INTERVAL;
  return Math.round(parsed);
}

/**
 * Repeat picker shared by quick add and task details. Quick presets cover the most common
 * schedules, while the custom row lets people repeat every N days, weeks, or months.
 */
export function RepeatPicker({
  value,
  onChange,
  variant = 'field',
  id,
  quickAdd = false,
  testIdBase,
  optionPrefix,
  triggerTestId,
}: RepeatPickerProps) {
  const [open, setOpen] = useState(false);
  const [customEvery, setCustomEvery] = useState('1');
  const [customUnit, setCustomUnit] = useState<RecurrenceUnit>('day');

  const isField = variant === 'field';
  const label = value ? recurrenceLabel(value, !isField) : null;
  const description = value ? recurrenceDescription(value) : null;
  const parsedEvery = Number(customEvery);
  const customValid =
    customEvery.trim() !== '' &&
    Number.isInteger(parsedEvery) &&
    parsedEvery >= 1 &&
    parsedEvery <= MAX_RECURRENCE_INTERVAL;

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setCustomEvery(String(value ? recurrenceEvery(value) : 1));
      setCustomUnit(value ? recurrenceUnit(value) : 'day');
    }
    setOpen(nextOpen);
  }

  function choose(next: Recurrence | null) {
    onChange(next);
    setOpen(false);
  }

  function applyCustom(everyValue: string, unit: RecurrenceUnit) {
    const parsed = Number(everyValue);
    if (
      everyValue.trim() === '' ||
      !Number.isInteger(parsed) ||
      parsed < 1 ||
      parsed > MAX_RECURRENCE_INTERVAL
    ) {
      return;
    }
    onChange(normalizeRecurrence({ every: parsed, unit }));
  }

  function handleEveryChange(nextValue: string) {
    setCustomEvery(nextValue);
    applyCustom(nextValue, customUnit);
  }

  function handleEveryBlur() {
    if (customValid) return;
    const clamped = String(clampEvery(customEvery));
    setCustomEvery(clamped);
    applyCustom(clamped, customUnit);
  }

  function handleUnitChange(nextUnit: RecurrenceUnit) {
    setCustomUnit(nextUnit);
    if (!customValid) {
      const clamped = String(clampEvery(customEvery));
      setCustomEvery(clamped);
      applyCustom(clamped, nextUnit);
      return;
    }
    applyCustom(customEvery, nextUnit);
  }

  const triggerAriaLabel = description
    ? `${isField ? 'Repeat: ' : ''}${isField ? recurrenceLabel(value!) : description}. Change repeat`
    : isField
      ? 'Does not repeat. Set repeat'
      : 'Set repeat';
  const summaryEvery = customValid ? parsedEvery : 1;

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          data-testid={triggerTestId}
          aria-label={triggerAriaLabel}
          className={cn(
            isField
              ? cn(
                  'text-field flex w-full items-center gap-2 text-left',
                  value ? 'text-ink' : 'text-faint',
                )
              : cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors hover:bg-hover data-[state=open]:bg-hover',
                  value ? 'text-today' : 'text-muted hover:text-ink',
                ),
          )}
        >
          <Repeat
            size={isField ? 15 : 14}
            className={cn(
              'shrink-0',
              isField ? (value ? 'text-accent' : 'text-faint') : undefined,
            )}
            aria-hidden="true"
          />
          <span className={cn('min-w-0 truncate', isField && 'flex-1')}>
            {label ?? (isField ? 'Does not repeat' : 'Repeat')}
          </span>
          {isField && (
            <ChevronDown size={14} className="shrink-0 text-faint" aria-hidden="true" />
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu-content w-[276px]"
          align="start"
          sideOffset={4}
          collisionPadding={12}
          data-quick-add-popover={quickAdd ? 'true' : undefined}
        >
          <div role="menu" aria-label="Repeat options">
            <RepeatOption
              label="Does not repeat"
              icon={<X size={15} aria-hidden="true" />}
              selected={value === null}
              testId={`${optionPrefix}-none`}
              onClick={() => choose(null)}
            />
            <div className="menu-separator" role="separator" />
            {RECURRENCE_OPTIONS.map((option) => (
              <RepeatOption
                key={option}
                label={recurrenceLabel(option)}
                icon={<Repeat size={15} aria-hidden="true" />}
                selected={value === option}
                testId={`${optionPrefix}-${option}`}
                onClick={() => choose(option)}
              />
            ))}
          </div>
          <div className="menu-separator" role="separator" />
          <div className="px-1.5 pt-0.5 pb-1">
            <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">
              Custom interval
            </p>
            <div className="flex items-center gap-1.5 text-[13px] text-muted">
              <span>Every</span>
              <input
                type="number"
                min={1}
                max={MAX_RECURRENCE_INTERVAL}
                step={1}
                inputMode="numeric"
                aria-label="Repeat interval"
                aria-invalid={customValid ? undefined : 'true'}
                data-testid={`${testIdBase}-every-input`}
                value={customEvery}
                onChange={(event) => handleEveryChange(event.target.value)}
                onBlur={handleEveryBlur}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    if (customValid) setOpen(false);
                  }
                }}
                className={cn(
                  'h-8 w-14 rounded-lg border bg-canvas px-1 text-center text-[13px] font-medium text-ink tabular-nums outline-none transition-colors focus:border-accent focus:ring-3 focus:ring-accent/15',
                  customValid ? 'border-line-strong' : 'border-danger',
                )}
              />
              <select
                aria-label="Repeat unit"
                data-testid={`${testIdBase}-unit-select`}
                value={customUnit}
                onChange={(event) => handleUnitChange(event.target.value as RecurrenceUnit)}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-canvas px-2 text-[13px] text-ink outline-none transition-colors focus:border-accent focus:ring-3 focus:ring-accent/15"
              >
                {RECURRENCE_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {recurrenceUnitLabel(unit, summaryEvery)}
                  </option>
                ))}
              </select>
            </div>
            <p
              className={cn(
                'mt-1.5 text-[11px] leading-4',
                customValid ? 'text-faint' : 'text-danger',
              )}
              data-testid={`${testIdBase}-custom-summary`}
            >
              {customValid
                ? `Repeats every ${parsedEvery} ${recurrenceUnitLabel(customUnit, parsedEvery)}.`
                : `Enter a number from 1 to ${MAX_RECURRENCE_INTERVAL}.`}
            </p>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
