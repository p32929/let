import { Redirect } from 'expo-router';

/**
 * The dashboard's job is now the Overview tab of Insights, rebuilt on the same
 * panel the engine uses. Keeping the route alive means any existing link or
 * back-stack entry still lands somewhere sensible.
 */
export default function DashboardRedirect() {
  return <Redirect href={{ pathname: '/insights', params: { tab: 'overview' } } as any} />;
}
