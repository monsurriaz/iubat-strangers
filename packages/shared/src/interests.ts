export interface InterestItem {
  readonly key: string;
  readonly emoji: string;
  readonly label: string;
}

export const INTERESTS = [
  { key: 'cricket', emoji: '🏏', label: 'Cricket' },
  { key: 'football', emoji: '⚽', label: 'Football' },
  { key: 'anime', emoji: '🎌', label: 'Anime' },
  { key: 'kdrama', emoji: '🎬', label: 'K-Drama' },
  { key: 'movies_series', emoji: '🍿', label: 'Movies and series' },
  { key: 'bangla_music', emoji: '🎵', label: 'Bangla bands and music' },
  { key: 'memes', emoji: '😂', label: 'Memes' },
  { key: 'gaming', emoji: '🎮', label: 'Gaming' },
  { key: 'coding_tech', emoji: '💻', label: 'Coding and tech' },
  { key: 'freelancing', emoji: '🧑‍💻', label: 'Freelancing' },
  { key: 'adda', emoji: '🌙', label: 'Adda and late-night chat' },
  { key: 'food', emoji: '☕', label: 'Coffee and street food' },
  { key: 'cha', emoji: '🍵', label: 'Cha lovers' },
  { key: 'traveling', emoji: '✈️', label: 'Traveling' },
  { key: 'photography', emoji: '📷', label: 'Photography' },
  { key: 'fitness', emoji: '🏋️', label: 'Gym and fitness' },
  { key: 'books', emoji: '📚', label: 'Books and literature' },
  { key: 'art', emoji: '🎨', label: 'Art and sketching' },
  { key: 'debate', emoji: '🗣️', label: 'Debate' },
  { key: 'business', emoji: '💼', label: 'Business' },
  { key: 'mental_health', emoji: '🫶', label: 'Mental health and ranting' },
  // Campus additions
  { key: 'study_help', emoji: '📝', label: 'Exam and study help' },
  { key: 'career', emoji: '🚀', label: 'Career and internships' },
  { key: 'campus_life', emoji: '🏫', label: 'Campus life and clubs' },
  { key: 'robotics', emoji: '🤖', label: 'Robotics and electronics' },
  { key: 'agri_nature', emoji: '🌱', label: 'Farming and nature' },
] as const satisfies readonly InterestItem[];

export type InterestKey = (typeof INTERESTS)[number]['key'];
