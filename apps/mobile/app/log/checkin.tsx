import { useLocalSearchParams } from 'expo-router';
import { BottomSheet } from '../../src/ui/BottomSheet';
import { CheckinSheet } from '../../src/features/log/CheckinSheet';

function CheckinRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <BottomSheet>
      <CheckinSheet editId={id} />
    </BottomSheet>
  );
}

export default CheckinRoute;
