import { Redirect } from 'expo-router';

/** Predictions moved into the unified Insights screen. */
export default function PredictionsRedirect() {
  return <Redirect href={{ pathname: '/insights', params: { tab: 'forecast' } } as any} />;
}
