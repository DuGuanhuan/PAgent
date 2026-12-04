// Public editorial samples for the demo. These are not a user's listening history.
export const listeningPicks = [
  {
    id:'the-river', type:'record', title:'The River', creator:'Ketil Bjørnstad & David Darling',
    year:1997, category:'室内爵士',
    caption:'钢琴和大提琴把旋律留在半空。戴上耳机，听两个乐器之间的停顿。',
    metadataSource:'https://ecmrecords.com/product/the-river-ketil-bjornstad-david-darling/',
    listenUrl:'https://music.apple.com/us/album/the-river/1444202398', listenService:'Apple Music'
  },
  {
    id:'mustt-mustt', type:'record', title:'Mustt Mustt', creator:'Nusrat Fateh Ali Khan',
    year:1990, category:'世界音乐',
    caption:'苏菲歌唱遇上 Michael Brook 的制作。先听标题曲里人声和低音怎样彼此回应。',
    metadataSource:'https://realworldrecords.com/releases/mustt-mustt/',
    listenUrl:'https://open.spotify.com/album/2XhRfLSlDsf4OUOPOXoL4M', listenService:'Spotify'
  },
  {
    id:'false-lankum', type:'record', title:'False Lankum', creator:'Lankum',
    year:2023, category:'实验民谣',
    caption:'爱尔兰民谣藏在低沉的持续音里。从 Go Dig My Grave 开始，听一首歌如何慢慢变得沉重。',
    metadataSource:'https://lankum.bandcamp.com/album/false-lankum',
    listenUrl:'https://lankum.bandcamp.com/album/false-lankum', listenService:'Bandcamp'
  }
];

function key(text) {
  return (text || '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
}
const creatorKey = text => (key(text).match(/[\p{L}\p{N}]+/gu) || []).sort().join(' ');

export function savedListeningPick(assets, pick) {
  return assets.find(asset => asset.type === 'record' && key(asset.title) === key(pick.title) &&
    (!asset.creator || creatorKey(asset.creator) === creatorKey(pick.creator)));
}
