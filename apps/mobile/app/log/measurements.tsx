import { useLocalSearchParams } from 'expo-router';
import { BottomSheet } from '../../src/ui/BottomSheet';
import { MeasurementsSheet } from '../../src/features/log/MeasurementsSheet';

function MeasurementsRoute() {
  // For a measurement item the timeline passes the session id.
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <BottomSheet>
      <MeasurementsSheet sessionId={id} />
    </BottomSheet>
  );
}

export default MeasurementsRoute;
