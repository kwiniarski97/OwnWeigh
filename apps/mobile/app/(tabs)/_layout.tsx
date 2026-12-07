import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { BottomNavigation, Icon } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/theme/theme';
import { useSession } from '../../src/auth/session';
import { ViewingPersonProvider } from '../../src/features/viewing/ViewingPersonContext';

const ICONS: Record<string, { on: string; off: string }> = {
  index: { on: 'home', off: 'home-outline' },
  timeline: { on: 'text-box', off: 'text-box-outline' },
  charts: { on: 'chart-line', off: 'chart-line-variant' },
  'you/index': { on: 'account', off: 'account-outline' },
};

function TabsLayout() {
  const { t } = useTranslation();
  const { loaded, account } = useSession();
  const theme = useAppTheme();
  if (loaded && !account) return <Redirect href="/onboarding/server" />;
  const titles: Record<string, string> = {
    index: t('nav.today'),
    timeline: t('nav.timeline'),
    charts: t('nav.charts'),
    'you/index': t('nav.you'),
  };
  return (
    <ViewingPersonProvider>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: theme.colors.background },
        }}
        tabBar={({ state, descriptors, emitter, navigateToTab, insets }) => (
          <BottomNavigation.Bar
            navigationState={state}
            safeAreaInsets={insets}
            onTabPress={(press) => {
              const { route } = press;
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (event.defaultPrevented) press.preventDefault();
              else navigateToTab(route.key);
            }}
            renderIcon={({ route, focused, color }) => (
              <Icon
                source={(ICONS[route.name] ?? ICONS.index)[focused ? 'on' : 'off']}
                size={24}
                color={color}
              />
            )}
            getLabelText={({ route }) =>
              descriptors[route.key]?.options.title ?? titles[route.name] ?? route.name
            }
          />
        )}
      >
        <Tabs.Screen name="index" options={{ title: titles.index }} />
        <Tabs.Screen name="timeline" options={{ title: titles.timeline }} />
        <Tabs.Screen name="charts" options={{ title: titles.charts }} />
        <Tabs.Screen name="you/index" options={{ title: titles['you/index'] }} />
      </Tabs>
    </ViewingPersonProvider>
  );
}

export default TabsLayout;
