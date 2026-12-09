import { useLocalSearchParams } from 'expo-router';
import { BottomSheet } from '../../src/ui/BottomSheet';
import { ShotSheet } from '../../src/features/log/ShotSheet';

function ShotRoute() {
  const { medicationId, id } = useLocalSearchParams<{ medicationId?: string; id?: string }>();
  return (
    <BottomSheet>
      <ShotSheet medicationId={medicationId} editId={id} />
    </BottomSheet>
  );
}

export default ShotRoute;
