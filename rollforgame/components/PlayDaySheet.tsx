import { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Chip } from '@/components/Chip';
import { IconButton, MIN_TARGET } from '@/components/IconButton';
import { Heading, cardShape, controlShape, readableColumn } from '@/components/Themed';
import { playTimeOn } from '@/services/plays';
import { countryFromLocale, deviceLocale } from '@/services/prices';
import { useAppTheme } from '@/theme/useAppTheme';

/** "Tue, Dec 8, 2026" in the phone's locale. */
export function playDateText(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/** Places whose calendars start on Sunday; the rest start on Monday. (Hermes can't tell.) */
const SUNDAY_FIRST = ['US', 'CA', 'MX', 'BR', 'AR', 'CO', 'PE', 'JP', 'KR', 'TW', 'HK', 'IN', 'IL', 'PH', 'ZA'];

const COLUMN = `${100 / 7}%` as const;

/**
 * Picks the day of a play: Today, Yesterday or a day in a small calendar, one
 * tap each. Days to come can't be picked. `day` is the one it is logged for
 * now. Colors are inline: on web, theme classes don't reach inside a Modal.
 */
export function PlayDaySheet({
  visible,
  title,
  day,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  day?: number;
  /** The time to log. */
  onPick: (at: number) => void;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const today = new Date();
  // Months back from this one.
  const [back, setBack] = useState(0);
  useEffect(() => {
    const d = new Date(day ?? Date.now());
    if (visible) setBack(Math.max(0, (today.getFullYear() - d.getFullYear()) * 12 + today.getMonth() - d.getMonth()));
  }, [visible, day]);
  if (!visible) return null;

  const month = new Date(today.getFullYear(), today.getMonth() - back, 1);
  const dayOf = (n: number) => new Date(month.getFullYear(), month.getMonth(), n);
  const firstWeekday = SUNDAY_FIRST.includes(countryFromLocale(deviceLocale()) ?? 'US') ? 0 : 1;
  const blanks = (month.getDay() - firstWeekday + 7) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const picked = day === undefined ? '' : new Date(day).toDateString();
  const pick = (d: Date) => onPick(playTimeOn(d, Date.now()));
  const ago = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - n);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <ScrollView
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
      >
        <View style={{ backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border, padding: 16, ...readableColumn }} accessibilityViewIsModal>
          <Heading style={{ color: c.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 12 }} numberOfLines={2} accessibilityRole="header">
            When did you play {title}?
          </Heading>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <Chip role="button" label="Today" selected={picked === today.toDateString()} onPress={() => pick(today)} />
            <Chip role="button" label="Yesterday" selected={picked === ago(1).toDateString()} onPress={() => pick(ago(1))} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <IconButton accessibilityLabel="Previous month" onPress={() => setBack(back + 1)} size={MIN_TARGET}>
              <Text style={{ color: c.link, fontSize: 22 }}>‹</Text>
            </IconButton>
            <Text style={{ color: c.textPrimary, fontSize: 14, fontWeight: '600' }} accessibilityLiveRegion="polite">
              {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </Text>
            <IconButton accessibilityLabel="Next month" onPress={() => setBack(back - 1)} size={MIN_TARGET} disabled={back === 0} style={{ opacity: back === 0 ? 0.3 : 1 }}>
              <Text style={{ color: c.link, fontSize: 22 }}>›</Text>
            </IconButton>
          </View>
          {/* Room for six weeks, so the arrows stay where they are. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', minHeight: 24 + 6 * 40 }}>
            {Array.from({ length: 7 }, (_, i) => (
              <Text
                key={`w${i}`}
                importantForAccessibility="no"
                accessibilityElementsHidden
                style={{ width: COLUMN, height: 24, textAlign: 'center', color: c.textMuted, fontSize: 12 }}
              >
                {/* October 1, 2023 was a Sunday. */}
                {new Date(2023, 9, 1 + firstWeekday + i).toLocaleDateString(undefined, { weekday: 'narrow' })}
              </Text>
            ))}
            {blanks > 0 && <View style={{ width: `${(blanks * 100) / 7}%`, height: 40 }} />}
            {Array.from({ length: days }, (_, i) => {
              const d = dayOf(i + 1);
              const future = d > today;
              const selected = d.toDateString() === picked;
              return (
                <TouchableOpacity
                  key={i}
                  onPress={() => pick(d)}
                  disabled={future}
                  accessibilityRole="button"
                  accessibilityLabel={playDateText(d.getTime())}
                  accessibilityState={{ disabled: future, selected }}
                  style={{ width: COLUMN, height: 40, padding: 2 }}
                >
                  <View
                    style={{
                      flex: 1, alignItems: 'center', justifyContent: 'center',
                      ...controlShape(theme),
                      borderColor: selected ? c.strong : 'transparent',
                      backgroundColor: selected ? c.primary : 'transparent',
                    }}
                  >
                    <Text style={{ fontSize: 14, color: selected ? c.onPrimary : c.textPrimary, opacity: future ? 0.35 : 1 }}>{i + 1}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            style={{ minHeight: MIN_TARGET, justifyContent: 'center', alignItems: 'center', marginTop: 4 }}
          >
            <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </Modal>
  );
}
