import { useLocalSearchParams } from 'expo-router';
import { BottomSheet } from '../../src/ui/BottomSheet';
import { PhotoSheet } from '../../src/features/photos/PhotoSheet';

function PhotoRoute() {
  // Editing: the id of any photo in my standalone group.
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <BottomSheet>
      <PhotoSheet editId={id} />
    </BottomSheet>
  );
}

export default PhotoRoute;
