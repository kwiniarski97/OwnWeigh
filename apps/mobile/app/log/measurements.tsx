import { useLocalSearchParams } from 'expo-router';
import { MeasurementsSheet } from '../../src/features/log/MeasurementsSheet';

function MeasurementsRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <MeasurementsSheet editId={id} />;
}

export default MeasurementsRoute;
