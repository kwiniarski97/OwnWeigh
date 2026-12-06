import { useLocalSearchParams } from 'expo-router';
import { ShotSheet } from '../../src/features/log/ShotSheet';

function ShotRoute() {
  const { medicationId } = useLocalSearchParams<{ medicationId?: string }>();
  return <ShotSheet medicationId={medicationId} />;
}

export default ShotRoute;
