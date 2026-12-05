import { router } from 'expo-router';

/**
 * Go back, or home when there is nothing to go back to (a screen opened
 * directly from a link or a refreshed browser tab has no history).
 */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
