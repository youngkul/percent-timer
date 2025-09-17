// app/index.tsx
// @ts-nocheck
import React, { useEffect, useRef, useState } from 'react';
import {
  SafeAreaView, ScrollView, View, Text, TextInput,
  TouchableOpacity, StyleSheet, Platform,
  KeyboardAvoidingView, Keyboard, TouchableWithoutFeedback,
  AppState,
} from 'react-native';
import * as Notifications from 'expo-notifications';

/* 포그라운드에서도 배너/사운드 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

export default function Index() {
  const [oneRM, setOneRM] = useState('150');
  const [percent, setPercent] = useState('70');
  const [round, setRound] = useState('2.5');
  const [rest, setRest] = useState('120'); // 초 단위 프리셋
  const [setsTotal, setSetsTotal] = useState('6');

  const [target, setTarget] = useState('');
  const [completed, setCompleted] = useState(0);

  // 남은 시간(초) UI 표시용 상태
  const [left, setLeft] = useState(0);
  // 휴식 종료 "절대 시각"(epoch ms). 이 값을 기준으로 남은 시간을 계산합니다.
  const [restEndAt, setRestEndAt] = useState<number | null>(null);
  const [inRest, setInRest] = useState(false);

  const notifIdRef = useRef<string | null>(null);

  /* 권한/채널(앱 시작 시 1회) */
  useEffect(() => {
    (async () => {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('rest-timer', {
          name: 'Rest Timer',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
          vibrationPattern: [0, 250, 250, 250],
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });
      }
      if (Platform.OS !== 'web') {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') await Notifications.requestPermissionsAsync();
      }
    })();
  }, []);

  /* 목표중량 계산 */
  useEffect(() => {
    const base = Number(oneRM) || 0;
    const p = (Number(percent) || 0) / 100;
    const inc = Number(round) || 2.5;
    const raw = base * p;
    const rounded = Math.round(raw / inc) * inc;
    setTarget(rounded.toFixed(1));
  }, [oneRM, percent, round]);

  /* 세트 완료 → 휴식 시작(알림 예약 + 종료시각 기록) */
  const completeSet = async () => {
    if (inRest) return;
    const sec = Number(rest) || 0;
    const endAt = Date.now() + sec * 1000;
    setRestEndAt(endAt);
    setInRest(true);
    // 즉시 한 번 계산해 UI 갱신
    setLeft(Math.max(0, Math.ceil((endAt - Date.now()) / 1000)));

    if (Platform.OS !== 'web') await rescheduleNotification(sec);

    // 웹 알림 권한 요청(필요 시)
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  };

  /* +1분 / -10초 / 건너뛰기 → 종료 시각 재설정(알림도 재예약) */
  const addTime = async (deltaSec: number) => {
    if (!inRest || !restEndAt) return;
    const newEnd = Math.max(Date.now(), restEndAt + deltaSec * 1000);
    setRestEndAt(newEnd);
    setLeft(Math.max(0, Math.ceil((newEnd - Date.now()) / 1000)));
    if (Platform.OS !== 'web') {
      const remain = Math.max(0, Math.ceil((newEnd - Date.now()) / 1000));
      await rescheduleNotification(remain);
    }
  };
  const skipRest = async () => {
    if (!inRest) return;
    setRestEndAt(Date.now());
    setLeft(0);
    if (Platform.OS !== 'web') await rescheduleNotification(0);
  };

  /* 벽시계 기반 틱: restEndAt 기준으로 남은 시간을 재계산 */
  useEffect(() => {
    if (!inRest || !restEndAt) return;

    const tick = () => {
      const remain = Math.max(0, Math.ceil((restEndAt - Date.now()) / 1000));
      setLeft(remain);
    };

    // 즉시 1회
    tick();
    // 1초 주기 업데이트
    const id = setInterval(tick, 1000);

    // 앱이 다시 활성화될 때도 즉시 갱신
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') tick();
    });

    return () => {
      clearInterval(id);
      sub?.remove?.();
    };
  }, [inRest, restEndAt]);

  /* 휴식 종료 처리 */
  useEffect(() => {
    if (!inRest) return;
    if (left <= 0) {
      setInRest(false);
      setRestEndAt(null);
      setCompleted(c => Math.min(c + 1, Number(setsTotal) || 0));
      if (Platform.OS !== 'web') { rescheduleNotification(0).catch(()=>{}); }

      if (Platform.OS === 'web') {
        try {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('휴식 종료', { body: '다음 세트를 시작하세요!' });
          }
          const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
          const ctx = new Ctx();
          const osc = ctx.createOscillator(); const gain = ctx.createGain();
          osc.type = 'sine'; osc.frequency.value = 880;
          osc.connect(gain); gain.connect(ctx.destination);
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01);
          osc.start(); osc.stop(ctx.currentTime + 0.2);
        } catch {}
        const prev = document.title; document.title = '⏰ 휴식 종료!'; setTimeout(() => (document.title = prev), 2500);
      }
    }
  }, [left, inRest, setsTotal]);

  /* 헬퍼들 */
  const add = (setter: (v: string) => void, cur: string, step: number, min = -Infinity, max = Infinity) => {
    const n = Math.max(min, Math.min(max, (Number(cur) || 0) + step));
    setter(String(n));
  };
  const resetSession = async () => {
    setCompleted(0);
    setInRest(false);
    setLeft(0);
    setRestEndAt(null);
    if (Platform.OS !== 'web') await rescheduleNotification(0);
  };
  const progress = (() => {
    const total = Number(setsTotal) || 0;
    if (!total) return 0;
    return Math.min((completed / total) * 100, 100);
  })();

  // 분 텍스트
  function labelMinText(min: number) { return `${min}분`; }

  /* 네이티브 알림 예약/취소: iOS(Date), Android(seconds) */
  async function rescheduleNotification(seconds: number) {
    try {
      if (notifIdRef.current) {
        await Notifications.cancelScheduledNotificationAsync(notifIdRef.current);
        notifIdRef.current = null;
      }
      const s = Math.ceil(seconds);
      if (s < 2) return;
      let id: string;
      if (Platform.OS === 'ios') {
        const fireAt = new Date(Date.now() + s * 1000);
        id = await Notifications.scheduleNotificationAsync({
          content: { title: '휴식 종료', body: '다음 세트를 시작하세요!', sound: 'default' },
          trigger: fireAt,
        });
      } else {
        id = await Notifications.scheduleNotificationAsync({
          content: { title: '휴식 종료', body: '다음 세트를 시작하세요!', sound: 'default' },
          trigger: { seconds: s, channelId: 'rest-timer' },
        });
      }
      notifIdRef.current = id;
    } catch {}
  }

  return (
    <SafeAreaView style={S.wrap}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 16 : 0}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={{ flex: 1 }}>
            <ScrollView
              contentContainerStyle={S.container}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
              showsVerticalScrollIndicator={false}
            >
              <View style={S.header}>
                <Text style={S.hTitle}>Percent Timer</Text>
                <Text style={S.hSub}>Plan • Rest • Track</Text>
                <View style={S.hWeightCard}>
                  <Text style={S.hLabel}>목표 중량</Text>
                  <Text style={S.hWeight}>{target ? `${target} kg` : '-'}</Text>
                </View>
              </View>

              <Card title="기준 설정">
                <Row>
                  <Field label="1RM (kg)"><Input value={oneRM} onChangeText={setOneRM} placeholder="150" /></Field>
                  <Spacer />
                  <Field label="퍼센트 (%)"><Input value={percent} onChangeText={setPercent} placeholder="70" /></Field>
                </Row>
                <Row>
                  <Field label="반올림 (kg)"><Input value={round} onChangeText={setRound} placeholder="2.5" /></Field>
                  <Spacer />
                  <Field label="세트 수"><Input value={setsTotal} onChangeText={setSetsTotal} placeholder="6" /></Field>
                </Row>
              </Card>

              <Card title="세션 진행">
                <View style={S.progressBox}>
                  <Text style={S.progressText}>진행 {completed} / {Number(setsTotal) || 0} 세트</Text>
                  <View style={S.progressBar}><View style={[S.progressFill, { width: `${progress}%` }]} /></View>
                </View>

                {!inRest ? (
                  <>
                    <Primary onPress={completeSet} title="세트 완료 → 휴식 시작" />
                    <Row tiny style={{ marginTop: 8 }}>
                      <Ghost onPress={() => add(setCompleted, String(completed), -1, 0)}>−1 세트</Ghost>
                      <Ghost onPress={() => add(setCompleted, String(completed), 1, 0, Number(setsTotal)||0)}>+1 세트</Ghost>
                    </Row>
                  </>
                ) : (
                  <View style={S.timerCard}>
                    <Text style={S.timerLabel}>휴식 중</Text>
                    <Text style={S.timer}>{`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`}</Text>
                    <Row tiny style={{ marginTop: 8 }}>
                      <Tiny onPress={() => addTime(+60)}>+1분</Tiny>
                      <Tiny onPress={() => addTime(-10)}>-10초</Tiny>
                      <Ghost onPress={skipRest}>건너뛰기</Ghost>
                    </Row>
                  </View>
                )}

                {/* 세션 리셋 + 분 단위 프리셋 셀렉트바 + 직접입력 */}
                <View style={{ marginTop: 8 }}>
                  <Row tiny style={{ marginBottom: 8 }}>
                    <Danger onPress={resetSession}>세션 리셋</Danger>
                  </Row>

                  <Label>휴식(분 프리셋)</Label>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.segRow}>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((m) => {
                      const sec = m * 60;
                      const on = Number(rest) === sec;
                      return (
                        <TouchableOpacity key={m} onPress={() => setRest(String(sec))}
                          style={[S.seg, on && S.segOn]}>
                          <Text style={[S.segText, on && S.segTextOn]}>{labelMinText(m)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <Row tiny style={{ marginTop: 8 }}>
                    <Label>직접 입력(초)</Label>
                    <MiniInput value={rest} onChangeText={setRest} placeholder="120" />
                  </Row>
                </View>
              </Card>

              <View style={{ height: 24 }} />
            </ScrollView>
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/* 재사용 UI */
function Card({ title, children }: any) { return (<View style={S.card}><Text style={S.cardTitle}>{title}</Text>{children}</View>); }
function Row({ children, tiny, style }: any) { return (<View style={[{ flexDirection:'row', alignItems:'flex-end', gap: tiny?8:16 }, style]}>{children}</View>); }
function Spacer() { return <View style={{ width: 16 }} />; }
function Field({ label, children }: any) { return (<View style={{ flex:1 }}><Label>{label}</Label>{children}</View>); }
function Label({ children }: any) { return <Text style={S.label}>{children}</Text>; }
function Input(props: any) { return <TextInput {...props} keyboardType="numeric" returnKeyType="done" blurOnSubmit onSubmitEditing={Keyboard.dismiss} placeholderTextColor="#6b7280" style={S.input} />; }
function MiniInput(props: any) { return <TextInput {...props} keyboardType="numeric" returnKeyType="done" blurOnSubmit onSubmitEditing={Keyboard.dismiss} placeholderTextColor="#6b7280" style={S.miniInput} />; }
function Tiny({ children, onPress }: any) { return (<TouchableOpacity onPress={onPress} style={S.tinyBtn}><Text style={S.tinyBtnText}>{children}</Text></TouchableOpacity>); }
function Ghost({ children, onPress }: any) { return (<TouchableOpacity onPress={onPress} style={S.ghost}><Text style={S.ghostText}>{children}</Text></TouchableOpacity>); }
function Primary({ title, onPress }: { title: string; onPress: () => void }) { return (<TouchableOpacity onPress={onPress} style={S.primary}><Text style={S.primaryText}>{title}</Text></TouchableOpacity>); }
function Danger({ children, onPress }: any) { return (<TouchableOpacity onPress={onPress} style={S.danger}><Text style={S.dangerText}>{children}</Text></TouchableOpacity>); }

/* 스타일 */
const BG = '#0b1020';
const SURFACE = '#121726';
const SURFACE2 = '#161b2a';
const BORDER = '#1f2740';
const TEXT = '#e5e7eb';
const MUTED = '#9aa3b2';
const ACCENT = '#5b8cff';
const GREEN = '#34d399';
const RED = '#ef4444';

const depth1 = Platform.select({ web: { boxShadow: '0 10px 24px rgba(0,0,0,0.35)' }, ios: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 10 } }, android: { elevation: 8 } });
const depth2 = Platform.select({ web: { boxShadow: '0 6px 16px rgba(0,0,0,0.28)' }, ios: { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } }, android: { elevation: 6 } });

const S = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: BG },
  container: { padding: 20, paddingBottom: 40, maxWidth: 840, alignSelf: 'center', width: '100%' },

  header: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER, borderRadius: 20, padding: 18, marginBottom: 16, ...depth1 },
  hTitle: { color: TEXT, fontSize: 22, fontWeight: '800' },
  hSub: { color: MUTED, marginTop: 2, marginBottom: 12 },
  hWeightCard: { backgroundColor: SURFACE2, borderWidth: 1, borderColor: BORDER, borderRadius: 16, padding: 14 },
  hLabel: { color: MUTED, marginBottom: 4, fontWeight: '600' },
  hWeight: { color: TEXT, fontSize: 40, fontWeight: '900', letterSpacing: 0.5 },

  card: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER, borderRadius: 20, padding: 16, marginBottom: 16, ...depth2 },
  cardTitle: { color: TEXT, fontWeight: '800', marginBottom: 12, fontSize: 16 },

  label: { color: MUTED, marginBottom: 6, fontWeight: '700', fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase' },
  input: { backgroundColor: SURFACE2, color: TEXT, borderWidth: 1, borderColor: BORDER, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, fontSize: 16 },
  miniInput: { backgroundColor: SURFACE2, color: TEXT, borderWidth: 1, borderColor: BORDER, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, minWidth: 90, textAlign: 'center' },

  primary: { backgroundColor: ACCENT, paddingVertical: 14, borderRadius: 14, alignItems: 'center', marginTop: 6 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },

  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: BORDER, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12 },
  ghostText: { color: TEXT, fontWeight: '700' },

  danger: { backgroundColor: '#0f1220', borderWidth: 1, borderColor: BORDER, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12 },
  dangerText: { color: RED, fontWeight: '800' },

  tinyBtn: {
    backgroundColor: '#0f1220',
    borderWidth: 1, borderColor: BORDER,
    paddingVertical: 8, paddingHorizontal: 12,
    borderRadius: 10,
    minWidth: 56, alignItems: 'center',
    marginRight: 8, marginTop: 8
  },
  tinyBtnText: { color: TEXT, fontWeight: '700' },

  // 분 프리셋 pill
  segRow: { paddingVertical: 4, paddingRight: 8 },
  seg: {
    paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: 999, borderWidth: 1, borderColor: BORDER,
    backgroundColor: 'transparent', marginRight: 8
  },
  segOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  segText: { color: TEXT, fontWeight: '800' },
  segTextOn: { color: '#fff' },

  progressBox: { marginBottom: 10 },
  progressText: { color: MUTED, marginBottom: 8, fontWeight: '700' },
  progressBar: { height: 10, backgroundColor: '#0f1324', borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: BORDER },
  progressFill: { height: 10, backgroundColor: GREEN, borderRadius: 999 },

  timerCard: { backgroundColor: SURFACE2, borderWidth: 1, borderColor: BORDER, borderRadius: 16, padding: 14, alignItems: 'center', marginTop: 8, ...depth2 },
  timerLabel: { color: MUTED, fontWeight: '700' },
  timer: { color: TEXT, fontSize: 44, fontWeight: '900', marginTop: 4 },
});
