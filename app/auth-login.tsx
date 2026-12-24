import { Ionicons } from '@expo/vector-icons';
import { triggerHaptic } from '@/lib/haptics';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, useReducedMotion } from '@/components/motion';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { Badge, Card, GhostButton, PrimaryButton } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { sicauAcademic } from '@/lib/sicauAcademic';
import { actions } from '@/lib/store';
import {
  normalizeCaptchaInput,
  sicauAuth,
  SicauAuthError,
  type CaptchaChallenge,
  type WechatLoginState,
} from '@/lib/sicauAuth';

type Mode = 'password' | 'sms' | 'wechat';

export default function AuthLoginScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const currentUser = useSicauAuthUser();

  const [mode, setMode] = useState<Mode>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 账号密码
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberPassword, setRememberPassword] = useState(false);
  const [hasSavedCreds, setHasSavedCreds] = useState(false);

  // 图形验证码（密码和短信共用）
  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaInput, setCaptchaInput] = useState('');
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [captchaShakeKey, setCaptchaShakeKey] = useState(0);
  const captchaLoadedRef = useRef(false);
  const captchaReqSeqRef = useRef(0);

  // 短信登录
  const [phone, setPhone] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowTs, setNowTs] = useState(() => Date.now());

  // 微信扫码
  const [wechatState, setWechatState] = useState<WechatLoginState | null>(null);
  const [loadingWechat, setLoadingWechat] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wechatFailedRef = useRef(false);
  const wechatActiveRef = useRef(false);
  const wechatStateRef = useRef<WechatLoginState | null>(null);
  const pwdInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const captchaInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  wechatStateRef.current = wechatState;

  const stopWechatPolling = useCallback(() => {
    wechatActiveRef.current = false;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    sicauAuth.stopWechatLogin();
  }, []);

  const refreshCaptcha = useCallback(async (opts?: { preserveError?: boolean; force?: boolean }) => {
    const seq = (captchaReqSeqRef.current += 1);
    setLoadingCaptcha(true);
    if (!opts?.preserveError) setError(null);
    setCaptchaInput('');
    try {
      const next = await sicauAuth.fetchCaptcha(undefined, { force: opts?.force });
      if (seq === captchaReqSeqRef.current) {
        setCaptcha(next);
        captchaLoadedRef.current = true;
      }
    } catch (err) {
      if (seq === captchaReqSeqRef.current && !opts?.preserveError) {
        setError(err instanceof Error ? err.message : '验证码加载失败，请重试');
      }
    } finally {
      if (seq === captchaReqSeqRef.current) {
        setLoadingCaptcha(false);
      }
    }
  }, []);

  const handleCaptchaTextChange = useCallback((raw: string) => {
    const normalized = normalizeCaptchaInput(raw);
    setCaptchaInput((prev) => {
      if (prev.length < 4 && normalized.length === 4) {
        triggerHaptic('selection');
      }
      return normalized;
    });
  }, []);

  useEffect(() => {
    void sicauAuth.getSavedCredentials().then((creds) => {
      if (creds) {
        setUsername(creds.username);
        setPassword(creds.password);
        setRememberPassword(true);
        setHasSavedCreds(true);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      stopWechatPolling();
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    };
  }, [stopWechatPolling]);

  useEffect(() => {
    if (currentUser) return;
    if (mode === 'password' || mode === 'sms') {
      stopWechatPolling();
      wechatFailedRef.current = false;
      if (!captchaLoadedRef.current) {
        captchaLoadedRef.current = true;
        void refreshCaptcha();
      }
    }
  }, [mode, currentUser, stopWechatPolling, refreshCaptcha]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = setInterval(() => {
      const now = Date.now();
      setNowTs(now);
      if (now >= cooldownUntil) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const pollWechatTick = useCallback(
    async (cur: WechatLoginState) => {
      if (!wechatActiveRef.current) return;
      try {
        const next = await sicauAuth.pollWechatLogin(cur);
        if (!wechatActiveRef.current) return;
        setWechatState(next);
        if (next.status === 'success') {
          stopWechatPolling();
          if (next.user?.displayName) actions.backfillProfile({ name: next.user.displayName });
          setNotice(next.user?.displayName ? `微信扫码登录成功，欢迎 ${next.user.displayName}` : '微信扫码登录成功');
          return;
        }
        if (next.status === 'expired' || next.status === 'bindRequired') {
          stopWechatPolling();
          return;
        }
        pollTimerRef.current = setTimeout(() => void pollWechatTick(next), 2500);
      } catch (err) {
        if (err instanceof SicauAuthError && err.code === 'cancelled') return;
        if (!wechatActiveRef.current) return;
        setError(err instanceof Error ? err.message : '微信登录轮询失败');
        pollTimerRef.current = setTimeout(() => void pollWechatTick(cur), 4000);
      }
    },
    [stopWechatPolling],
  );

  const startWechatFlow = useCallback(async () => {
    stopWechatPolling();
    wechatFailedRef.current = false;
    setLoadingWechat(true);
    setError(null);
    setNotice(null);
    try {
      const started = await sicauAuth.startWechatLogin();
      setWechatState(started);
      wechatActiveRef.current = true;
      pollTimerRef.current = setTimeout(() => void pollWechatTick(started), 2500);
    } catch (err) {
      wechatFailedRef.current = true;
      setError(err instanceof Error ? err.message : '获取微信登录二维码失败');
    } finally {
      setLoadingWechat(false);
    }
  }, [pollWechatTick, stopWechatPolling]);

  useEffect(() => {
    if (!currentUser && mode === 'wechat' && !wechatState && !loadingWechat && !wechatFailedRef.current) {
      void startWechatFlow();
    }
  }, [mode, currentUser, wechatState, loadingWechat, startWechatFlow]);

  // 切后台暂停微信轮询省电；切去微信确认后返回 App 时自动补一次轮询并恢复
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        if (pollTimerRef.current) {
          clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        return;
      }
      if (mode !== 'wechat' || currentUser) return;
      const active = wechatStateRef.current;
      if (!active || active.status === 'expired' || active.status === 'success' || active.status === 'bindRequired') return;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      wechatActiveRef.current = true;
      void sicauAuth
        .pollWechatLogin(active)
        .then((res) => {
          if (!wechatActiveRef.current) return;
          setWechatState(res);
          if (res.status === 'success') {
            stopWechatPolling();
            if (res.user?.displayName) actions.backfillProfile({ name: res.user.displayName });
            setNotice(res.user?.displayName ? `微信扫码登录成功，欢迎 ${res.user.displayName}` : '微信扫码登录成功');
          } else if (res.status !== 'expired' && res.status !== 'bindRequired') {
            pollTimerRef.current = setTimeout(() => void pollWechatTick(res), 2500);
          }
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [mode, currentUser, pollWechatTick, stopWechatPolling]);

  const handlePasswordLogin = async () => {
    if (busy) return;
    if (!captcha) {
      setError('请先加载图形验证码');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const profile = await sicauAuth.loginWithPassword({
        username,
        password,
        captcha: captchaInput,
        uuid: captcha.uuid,
        rememberPassword,
      });
      if (profile.displayName) actions.backfillProfile({ name: profile.displayName });
      if (!rememberPassword) {
        setPassword('');
        setHasSavedCreds(false);
      } else {
        setHasSavedCreds(true);
      }
      setNotice(
        profile.displayName
          ? `登录成功，欢迎 ${profile.displayName}！现在可一键同步课表、成绩与考试`
          : '登录成功，现在可一键同步课表、成绩与考试',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '登录失败';
      if (err instanceof SicauAuthError && err.code === 'invalid_captcha') {
        setError(`${msg}，已为你刷新验证码`);
        setCaptchaShakeKey((k) => k + 1);
        triggerHaptic('error');
        void refreshCaptcha({ preserveError: true, force: true });
        if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
        focusTimerRef.current = setTimeout(() => captchaInputRef.current?.focus(), 120);
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendSms = async () => {
    if (busy) return;
    if (!captcha) {
      setError('请先加载图形验证码');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sicauAuth.sendSmsCode({
        phone,
        captcha: captchaInput,
        uuid: captcha.uuid,
      });
      setCooldownUntil(res.cooldownUntil);
      setNowTs(Date.now());
      setNotice('短信验证码已发送，请注意查收');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '短信发送失败';
      if (err instanceof SicauAuthError && err.code === 'invalid_captcha') {
        setError(`${msg}，已为你刷新验证码`);
        setCaptchaShakeKey((k) => k + 1);
        triggerHaptic('error');
        void refreshCaptcha({ preserveError: true, force: true });
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSmsLogin = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const profile = await sicauAuth.loginWithSms({ phone, code: smsCode });
      if (profile.displayName) actions.backfillProfile({ name: profile.displayName });
      setSmsCode('');
      setNotice(profile.displayName ? `短信登录成功，欢迎 ${profile.displayName}` : '短信登录成功');
    } catch (err) {
      setError(err instanceof Error ? err.message : '短信登录失败');
    } finally {
      setBusy(false);
    }
  };

  const handleClearSaved = async () => {
    await sicauAuth.clearSavedCredentials();
    setUsername('');
    setPassword('');
    setRememberPassword(false);
    setHasSavedCreds(false);
    setNotice('已清除本地保存的账号与密码');
  };

  const handleLogout = async () => {
    stopWechatPolling();
    sicauAcademic.clearCache();
    await sicauAuth.logout();
    captchaLoadedRef.current = false;
    setCaptcha(null);
    setCaptchaInput('');
    setSmsCode('');
    setWechatState(null);
    setNotice('已退出登录并清空内存缓存');
  };

  const cooldownLeft = Math.max(0, Math.ceil((cooldownUntil - nowTs) / 1000));

  return (
    <AppBackground watermark={false} maxWidth={680}>
      <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View
          style={{
            paddingTop: insets.top + 8,
            paddingHorizontal: spacing.md,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <PressScale
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/me'))}
            scaleTo={0.9}
            contentStyle={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: t.surfaceAlt,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="chevron-back" size={20} color={t.text} />
          </PressScale>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>川农统一认证</Text>
        </View>

        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 80, gap: spacing.lg }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {currentUser ? (
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ gap: 4, flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: t.text }}>已登录：{currentUser.username}</Text>
                  <Text style={{ fontSize: 12, color: t.textSecondary }}>
                    会话加密保存于系统安全存储（直连学校 WebVPN，不经过任何第三方服务器）
                  </Text>
                </View>
                <Badge text="在线" tone="primary" />
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="查看成绩排名" onPress={() => router.push('/grades')} />
                </View>
                <View style={{ flex: 1 }}>
                  <GhostButton label="查看考试" onPress={() => router.push('/exams' as never)} />
                </View>
              </View>

              <GhostButton label="退出当前账号" icon="log-out-outline" onPress={() => void handleLogout()} />
              {hasSavedCreds ? (
                <GhostButton label="清除已保存的账号密码" icon="trash-outline" onPress={() => void handleClearSaved()} />
              ) : null}
            </Card>
          ) : (
            <>
              {/* 登录模式切换 */}
              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: t.surfaceAlt,
                  borderRadius: radius.md,
                  padding: 4,
                  gap: 4,
                }}
              >
                {(
                  [
                    ['password', '账号密码'],
                    ['sms', '短信登录'],
                    ['wechat', '微信扫码'],
                  ] as [Mode, string][]
                ).map(([key, label]) => {
                  const active = mode === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => {
                        setError(null);
                        setNotice(null);
                        setMode(key);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 9,
                        borderRadius: radius.sm,
                        alignItems: 'center',
                        backgroundColor: active ? t.surface : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: active ? '700' : '500',
                          color: active ? t.text : t.textSecondary,
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Card style={{ gap: 12 }}>
                {mode === 'password' ? (
                  <>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderWidth: 1,
                        borderColor: t.border,
                        borderRadius: radius.sm,
                        paddingHorizontal: 11,
                        gap: 8,
                      }}
                    >
                      <Ionicons name="person-outline" size={16} color={t.textTertiary} />
                      <TextInput
                        placeholder="学号 / 统一认证账号"
                        placeholderTextColor={t.textTertiary}
                        value={username}
                        onChangeText={setUsername}
                        autoCapitalize="none"
                        autoCorrect={false}
                        textContentType="username"
                        autoComplete="username"
                        returnKeyType="next"
                        onSubmitEditing={() => pwdInputRef.current?.focus()}
                        style={{
                          flex: 1,
                          paddingVertical: 11,
                          color: t.text,
                          fontSize: 14.5,
                        }}
                      />
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderWidth: 1,
                        borderColor: t.border,
                        borderRadius: radius.sm,
                        paddingHorizontal: 11,
                        gap: 8,
                      }}
                    >
                      <Ionicons name="lock-closed-outline" size={16} color={t.textTertiary} />
                      <TextInput
                        ref={pwdInputRef}
                        placeholder="统一认证密码"
                        placeholderTextColor={t.textTertiary}
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        textContentType="password"
                        autoComplete="password"
                        returnKeyType="next"
                        onSubmitEditing={() => captchaInputRef.current?.focus()}
                        style={{
                          flex: 1,
                          paddingVertical: 11,
                          color: t.text,
                          fontSize: 14.5,
                        }}
                      />
                      <Pressable
                        onPress={() => setShowPassword((v) => !v)}
                        hitSlop={10}
                        accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
                      >
                        <Ionicons
                          name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                          size={18}
                          color={t.textTertiary}
                        />
                      </Pressable>
                    </View>

                    <CaptchaRow
                      captcha={captcha}
                      loading={loadingCaptcha}
                      value={captchaInput}
                      onChangeText={handleCaptchaTextChange}
                      onRefresh={() => void refreshCaptcha({ force: true })}
                      inputRef={captchaInputRef}
                      returnKeyType="go"
                      onSubmitEditing={() => void handlePasswordLogin()}
                      shakeKey={captchaShakeKey}
                    />

                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={{ fontSize: 13, color: t.text }}>记住密码（加密存本机安全存储）</Text>
                        <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 2 }}>默认关闭，仅保存在 Keychain / Keystore</Text>
                      </View>
                      <Switch
                        value={rememberPassword}
                        onValueChange={setRememberPassword}
                        trackColor={{ false: t.border, true: t.primary }}
                        thumbColor="#FFFFFF"
                        ios_backgroundColor={t.border}
                      />
                    </View>

                    <PrimaryButton
                      label={busy ? '登录中…' : '登录川农统一认证'}
                      onPress={() => void handlePasswordLogin()}
                      disabled={busy}
                    />
                    {hasSavedCreds ? (
                      <GhostButton label="清除已保存账号密码" icon="trash-outline" onPress={() => void handleClearSaved()} />
                    ) : null}
                  </>
                ) : null}

                {mode === 'sms' ? (
                  <>
                    <TextInput
                      placeholder="绑定的 11 位手机号"
                      placeholderTextColor={t.textTertiary}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      style={{
                        borderWidth: 1,
                        borderColor: t.border,
                        borderRadius: radius.sm,
                        paddingHorizontal: 12,
                        paddingVertical: 11,
                        color: t.text,
                        fontSize: 14.5,
                      }}
                    />

                    <CaptchaRow
                      captcha={captcha}
                      loading={loadingCaptcha}
                      value={captchaInput}
                      onChangeText={handleCaptchaTextChange}
                      onRefresh={() => void refreshCaptcha({ force: true })}
                      shakeKey={captchaShakeKey}
                    />

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TextInput
                        placeholder="短信验证码"
                        placeholderTextColor={t.textTertiary}
                        value={smsCode}
                        onChangeText={setSmsCode}
                        keyboardType="number-pad"
                        style={{
                          flex: 1,
                          borderWidth: 1,
                          borderColor: t.border,
                          borderRadius: radius.sm,
                          paddingHorizontal: 12,
                          paddingVertical: 11,
                          color: t.text,
                          fontSize: 14.5,
                        }}
                      />
                      <GhostButton
                        label={cooldownLeft > 0 ? `${cooldownLeft}s` : '发验证码'}
                        onPress={() => void handleSendSms()}
                        disabled={busy || cooldownLeft > 0}
                      />
                    </View>

                    <PrimaryButton
                      label={busy ? '登录中…' : '短信登录'}
                      onPress={() => void handleSmsLogin()}
                      disabled={busy}
                    />
                  </>
                ) : null}

                {mode === 'wechat' ? (
                  <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                    {loadingWechat ? (
                      <ActivityIndicator size="large" color={t.primary} />
                    ) : wechatState?.url ? (
                      <>
                        <QrCodeSvg value={wechatState.url} size={188} />
                        <Badge
                          text={wechatState.message}
                          tone={wechatState.status === 'expired' || wechatState.status === 'bindRequired' ? 'warn' : 'primary'}
                        />
                        <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                          <View style={{ flex: 1 }}>
                            <PrimaryButton
                              label="打开链接"
                              icon="open-outline"
                              onPress={() => void Linking.openURL(wechatState.url).catch(() => {})}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <GhostButton
                              label="分享链接"
                              icon="share-outline"
                              onPress={() => void Share.share({ message: wechatState.url })}
                            />
                          </View>
                        </View>
                        <GhostButton label="刷新二维码" icon="refresh-outline" onPress={() => void startWechatFlow()} />
                      </>
                    ) : (
                      <GhostButton label="生成微信登录二维码" icon="qr-code-outline" onPress={() => void startWechatFlow()} />
                    )}
                  </View>
                ) : null}
              </Card>
            </>
          )}

          {error ? (
            <Card style={{ backgroundColor: t.dangerSoft, borderColor: 'transparent' }}>
              <Text style={{ fontSize: 12.5, color: t.danger, lineHeight: 19 }}>{error}</Text>
            </Card>
          ) : null}
          {notice ? (
            <Card style={{ backgroundColor: t.primarySoft, borderColor: 'transparent' }}>
              <Text style={{ fontSize: 12.5, color: t.primary, lineHeight: 19 }}>{notice}</Text>
            </Card>
          ) : null}

          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>其他导入方式（兜底）</Text>
            <Text style={{ fontSize: 12, color: t.textSecondary, lineHeight: 18 }}>
              所有认证请求直接发往学校 WebVPN，泥龙课表没有自有服务器。如果统一认证接口临时调整，你仍可使用：
            </Text>
            <GhostButton label="内置浏览器登录教务网" icon="globe-outline" onPress={() => router.push('/web-import')} />
            <GhostButton label="免登录课表截图 OCR" icon="image-outline" onPress={() => router.push('/import-image')} />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </AppBackground>
  );
}

function CaptchaRow({
  captcha,
  loading,
  value,
  onChangeText,
  onRefresh,
  inputRef,
  returnKeyType,
  onSubmitEditing,
  shakeKey = 0,
}: {
  captcha: CaptchaChallenge | null;
  loading: boolean;
  value: string;
  onChangeText: (v: string) => void;
  onRefresh: () => void;
  inputRef?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  returnKeyType?: 'done' | 'go' | 'next';
  onSubmitEditing?: () => void;
  shakeKey?: number;
}) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (shakeKey <= 0 || reduced) return;
    shakeX.value = withSequence(
      withTiming(-7, { duration: 45 }),
      withTiming(7, { duration: 55 }),
      withTiming(-5, { duration: 50 }),
      withTiming(5, { duration: 50 }),
      withTiming(0, { duration: 45 }),
    );
  }, [reduced, shakeKey, shakeX]);

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  return (
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, shakeStyle]}>
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: t.border,
          borderRadius: radius.sm,
          paddingHorizontal: 11,
          gap: 8,
        }}
      >
        <Ionicons name="shield-outline" size={16} color={t.textTertiary} />
        <TextInput
          ref={inputRef}
          placeholder="图形验证码（点击右图换一张）"
          placeholderTextColor={t.textTertiary}
          value={value}
          onChangeText={onChangeText}
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          style={{
            flex: 1,
            paddingVertical: 11,
            color: t.text,
            fontSize: 14.5,
          }}
        />
      </View>
      <Pressable
        onPress={onRefresh}
        accessibilityLabel="刷新图形验证码"
        style={({ pressed }) => ({
          width: 116,
          height: 44,
          borderRadius: radius.sm,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          opacity: pressed ? 0.78 : 1,
        })}
      >
        {loading ? (
          <ActivityIndicator size="small" color={t.primary} />
        ) : captcha ? (
          <Image source={{ uri: captcha.dataUri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
        ) : (
          <Text style={{ fontSize: 11.5, color: t.textTertiary }}>点击加载</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}
