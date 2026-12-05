import '@/global.css';

import { NAV_THEME } from '@/lib/theme';
import { ThemeProvider } from '@react-navigation/native';
import { PortalHost } from '@rn-primitives/portal';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'nativewind';
import { useColorScheme as useSystemColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import * as React from 'react';
import { storage } from '@/lib/storage';
import { ErrorBoundary as CustomErrorBoundary } from '@/components/ErrorBoundary';
import { palettes } from '@/lib/design/tokens';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export default function RootLayout() {
  const systemColorScheme = useSystemColorScheme();
  const { colorScheme, setColorScheme } = useColorScheme();

  // Restore the theme the user chose last time.
  React.useEffect(() => {
    storage.getItem('color-scheme').then((saved) => {
      if (saved === 'dark' || saved === 'light') setColorScheme(saved);
    });
  }, []);

  const activeColorScheme = colorScheme ?? systemColorScheme ?? 'light';
  const isDark = activeColorScheme === 'dark';

  const c = isDark ? palettes.dark : palettes.light;

  return (
    <CustomErrorBoundary>
      <KeyboardProvider>
        <GestureHandlerRootView
          style={{ flex: 1, backgroundColor: c.bg }}
        >
          <ThemeProvider value={NAV_THEME[activeColorScheme]}>
            <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={c.bg} />
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: c.bg },
                headerShadowVisible: false,
                headerTintColor: c.text,
                headerTitleStyle: { fontWeight: '700' },
                contentStyle: { backgroundColor: c.bg },
              }}
            />
            <PortalHost />
          </ThemeProvider>
        </GestureHandlerRootView>
      </KeyboardProvider>
    </CustomErrorBoundary>
  );
}
