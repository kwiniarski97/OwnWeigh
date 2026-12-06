import { useLocalSearchParams } from 'expo-router';
import { CheckinSheet } from '../../src/features/log/CheckinSheet';

function CheckinRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <CheckinSheet editId={id} />;
}

export default CheckinRoute;
