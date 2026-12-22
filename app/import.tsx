import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, Reveal } from '@/components/motion';
import { Badge, Card, PrimaryButton, SectionTitle } from '@/components/UIKit';
import { spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useAppState } from '@/lib/store';

const STEPS = [
  '登录教务系统（校外走校园 VPN）',
  '进入「我的课表 / 课表查询」页面',
  '点击底部「导入这个页面」并核对课程',
];

export default function ImportScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings } = useAppState();

  return (
    <AppBackground watermark={false}>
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
          onPress={() => router.back()}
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
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>导入课表</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 80, gap: spacing.lg }}
        showsVerticalScrollIndicator={false}
      >
        <Reveal index={0}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="globe-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>教务网登录导入</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  内置浏览器登录，密码不经过 App
                </Text>
              </View>
              <Badge text="推荐" tone="primary" />
            </View>
            <PrimaryButton label="打开教务网并导入" icon="open-outline" onPress={() => router.push('/web-import')} />
          </Card>
        </Reveal>

        <Reveal index={1}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="image-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>课表截图导入</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  免登录，本机离线识别不上传
                </Text>
              </View>
              <Badge text="免登录" tone="warn" />
            </View>
            <PrimaryButton label="选择课表截图" icon="image-outline" onPress={() => router.push('/import-image')} />
          </Card>
        </Reveal>

        <Reveal index={2}>
          <SectionTitle title="教务导入三步走" />
          <Card style={{ gap: 12 }}>
            {STEPS.map((text, i) => (
              <View key={text} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: t.primarySoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: t.primary }}>{i + 1}</Text>
                </View>
                <Text style={{ flex: 1, fontSize: 13.5, color: t.textSecondary }}>{text}</Text>
              </View>
            ))}
          </Card>
        </Reveal>

        <Reveal index={3}>
          <Card onPress={() => router.push('/settings')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="location-outline" size={18} color={t.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                  当前校区：{settings.campus}校区
                </Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  导入会替换现有课表；如需切换校区请点这里
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.textTertiary} />
            </View>
          </Card>
        </Reveal>
      </ScrollView>
    </AppBackground>
  );
}
