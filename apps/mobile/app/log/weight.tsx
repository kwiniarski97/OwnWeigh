import { useLocalSearchParams } from 'expo-router';
import { WeightSheet } from '../../src/features/log/WeightSheet';

function WeightRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <WeightSheet editId={id} />;
}

export default WeightRoute;
