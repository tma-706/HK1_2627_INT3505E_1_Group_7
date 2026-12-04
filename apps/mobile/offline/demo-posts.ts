import type { PublicPost } from '@lost-found/public-feed';
import { xuanThuyDemoSearchPoints, type Coordinates } from '@lost-found/post-rules/geo';

export type DemoPost = PublicPost & { searchPoint: Coordinates };

type DemoDetails = Pick<DemoPost, 'postId' | 'title' | 'description' | 'areaId' | 'publicLocationLabel' | 'occurredAt' | 'searchPoint'>;

function demo(details: DemoDetails, imageNames: string[]): DemoPost {
  return {
    ...details,
    type: 'found',
    categoryId: 'uncategorized',
    publishedAt: details.occurredAt,
    status: 'open',
    visibility: 'visible',
    custody: 'heldByFinder',
    author: { displayName: 'Dữ liệu mẫu' },
    shareUrl: '',
    photos: imageNames.map((name, index) => ({
      imageId: name,
      url: `asset:/demo-posts/${name}.jpg`,
      altText: `Ảnh ${index + 1} · ${details.title}`,
    })),
  };
}

export const demoPosts = [
  demo({
    postId: 'fixture-found-keys',
    title: 'Chùm chìa khóa móc xanh',
    description: 'Chùm chìa khóa có móc màu xanh, nhặt gần thư viện.',
    areaId: 'library',
    publicLocationLabel: 'Sảnh tầng 1 nhà C1T',
    occurredAt: '2026-12-02T09:15:00+07:00',
    searchPoint: xuanThuyDemoSearchPoints.library,
  }, ['keys-1', 'keys-2']),
  demo({
    postId: 'fixture-found-bottle',
    title: 'Bình giữ nhiệt xanh ngọc',
    description: 'Bình kim loại màu xanh ngọc có nắp vặn màu đen.',
    areaId: 'gym',
    publicLocationLabel: 'Ghế cạnh sân vận động',
    occurredAt: '2026-12-01T17:10:00+07:00',
    searchPoint: xuanThuyDemoSearchPoints.sports,
  }, ['bottle-1', 'bottle-2', 'bottle-3']),
  demo({
    postId: 'fixture-found-umbrella',
    title: 'Ô gấp màu đen',
    description: 'Ô gấp có dây đeo tay, để lại cạnh giảng đường.',
    areaId: 'vnu-xuan-thuy',
    publicLocationLabel: 'Sảnh giảng đường A2',
    occurredAt: '2026-12-01T11:35:00+07:00',
    searchPoint: { latitude: 21.03929, longitude: 105.7831966 },
  }, ['umbrella']),
  demo({
    postId: 'fixture-found-earbuds',
    title: 'Hộp tai nghe không dây màu kem',
    description: 'Hộp sạc có đủ hai tai nghe, nhặt ở khu nhà E3.',
    areaId: 'vnu-xuan-thuy',
    publicLocationLabel: 'Ghế gần lối vào nhà E3',
    occurredAt: '2026-11-30T14:05:00+07:00',
    searchPoint: { latitude: 21.0382651, longitude: 105.7826065 },
  }, ['earbuds-1', 'earbuds-2']),
  demo({
    postId: 'fixture-found-pencil-case',
    title: 'Túi bút vải xanh đậm',
    description: 'Túi bút vải có khóa kéo, để trên bàn đọc.',
    areaId: 'library',
    publicLocationLabel: 'Bàn đọc thư viện ĐHQGHN',
    occurredAt: '2026-11-29T10:20:00+07:00',
    searchPoint: xuanThuyDemoSearchPoints.library,
  }, ['pencil-case']),
  demo({
    postId: 'fixture-found-glasses',
    title: 'Kính gọng đen và hộp đựng',
    description: 'Kính gọng đen đi kèm hộp nhựa trong màu khói.',
    areaId: 'vnu-xuan-thuy',
    publicLocationLabel: 'Sảnh hội trường Vũ Đình Liên',
    occurredAt: '2026-11-28T15:40:00+07:00',
    searchPoint: { latitude: 21.0389822, longitude: 105.7813733 },
  }, ['glasses']),
  demo({
    postId: 'fixture-found-notebook',
    title: 'Sổ tay bìa đỏ rượu',
    description: 'Sổ tay nhỏ với bìa trơn, để quên trên ghế.',
    areaId: 'vnu-xuan-thuy',
    publicLocationLabel: 'Sảnh tòa nhà Sunwah',
    occurredAt: '2026-11-27T08:45:00+07:00',
    searchPoint: { latitude: 21.0373589, longitude: 105.7822598 },
  }, ['notebook']),
  demo({
    postId: 'fixture-found-cap',
    title: 'Mũ lưỡi trai xanh navy',
    description: 'Mũ vải trơn, nhặt gần khu tập thể thao.',
    areaId: 'gym',
    publicLocationLabel: 'Lối đi cạnh sân vận động',
    occurredAt: '2026-11-26T16:30:00+07:00',
    searchPoint: xuanThuyDemoSearchPoints.sports,
  }, ['cap']),
];
