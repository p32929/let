import { Redirect } from 'expo-router';

/** Findings moved into the unified Insights screen. */
export default function PatternsRedirect() {
  return <Redirect href={{ pathname: '/insights', params: { tab: 'findings' } } as any} />;
}
