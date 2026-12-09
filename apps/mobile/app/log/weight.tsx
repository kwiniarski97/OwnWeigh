import { useLocalSearchParams } from 'expo-router';
import { BottomSheet } from '../../src/ui/BottomSheet';
import { WeightSheet } from '../../src/features/log/WeightSheet';

function WeightRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <BottomSheet>
      <WeightSheet editId={id} />
    </BottomSheet>
  );
}

export default WeightRoute;
