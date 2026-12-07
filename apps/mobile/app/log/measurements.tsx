import { useLocalSearchParams } from 'expo-router';
import { MeasurementsSheet } from '../../src/features/log/MeasurementsSheet';

function MeasurementsRoute() {
  // For a measurement item the timeline passes the session id.
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <MeasurementsSheet sessionId={id} />;
}

export default MeasurementsRoute;
