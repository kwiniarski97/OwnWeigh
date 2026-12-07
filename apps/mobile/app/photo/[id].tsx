import { useLocalSearchParams } from 'expo-router';
import { PhotoViewer } from '../../src/features/photos/PhotoViewer';

/** `revealed=1` when opened from a thumbnail the person already revealed. */
export default function PhotoRoute() {
  const { id, revealed } = useLocalSearchParams<{ id: string; revealed?: string }>();
  return <PhotoViewer id={id} revealed={revealed === '1'} />;
}
