import { useLocalSearchParams } from 'expo-router';
import { ShotSheet } from '../../src/features/log/ShotSheet';

function ShotRoute() {
  const { medicationId, id } = useLocalSearchParams<{ medicationId?: string; id?: string }>();
  return <ShotSheet medicationId={medicationId} editId={id} />;
}

export default ShotRoute;
