import { useLocalSearchParams } from 'expo-router';
import { PhotoSheet } from '../../src/features/photos/PhotoSheet';

function PhotoRoute() {
  // Editing: the id of any photo in my standalone group.
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <PhotoSheet editId={id} />;
}

export default PhotoRoute;
