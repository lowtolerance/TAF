// A deterministic catalog. One ordinary SQLite connection per visit.
export const sampleQuery = `SELECT ar.name AS artist, COUNT(*) AS albums,
       ROUND(AVG(a.price), 2) AS avg_price
FROM albums AS a
JOIN artists AS ar ON ar.id = a.artist_id
GROUP BY ar.id
ORDER BY avg_price DESC;`;

const artists = [
  ['Mira Vale','Tokyo'], ['Westbound','Detroit'], ['June Lake','London'],
  ['Atlas Club','Berlin'], ['Tide Signal','Lisbon'], ['Palm Radio','Lagos'],
  ['Sol Reyes','Mexico City'], ['Cedar & Pine','Vancouver'], ['Elio Moss','Turin'],
  ['Nina Bell','Chicago'], ['Jules West','Paris'], ['Soft Circuit','Seoul'],
];
const titles = [
  'After the Rain','Neon Drift','Quiet Hours','Glass Cities','Ocean Drive','Golden Hour',
  'Desert Bloom','Slow Motion','Velvet Skies','Midnight Blue','Paper Planes','Static Dreams',
  'Lunar Transit','Echo Chamber','The Long Way Home','Soft Focus','Island Time','In Transit',
  'Second Sun','Between Lines','Winter Light','Daybreak','North Star','Room Tone',
  'Morning Tide','Silver Screen','Sparrow','Electric Violet','Open Water','Last Train',
  'Northern Lights','New Leaves','Film Grain','Red Clay','Field Notes','Night Bus',
  'October Sky','Amber Waves','South Loop','Chrome Horizon','Understory','Parallel Lines',
  'Sun on Glass','Pacific Time','Wild Honey','Seven Moons','Night Window','Blue Shift',
  'Looking West','Signal Hill','Early Summer','After Hours','Under the Bridge','Low Tide',
  'Mirador','Into the Woods','In Bloom','Skyline','Cold Front','Little Satellites',
  'White Noise','Orbit','Night Swimming','On the Wire','Garden State','Stereo Sunset',
  'Moonrise','Skywriting','Homecoming','Two Rivers','Lighthouse','Spring Theory',
];

export function seed(db) {
  db.exec(`
    BEGIN;
    CREATE TABLE artists (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, city TEXT);
    CREATE TABLE labels (id INTEGER PRIMARY KEY, name TEXT NOT NULL, founded INTEGER);
    CREATE TABLE albums (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      genre TEXT NOT NULL,
      year INTEGER NOT NULL,
      format TEXT DEFAULT 'Vinyl',
      price REAL,
      artist_id INTEGER NOT NULL REFERENCES artists(id),
      label_id INTEGER REFERENCES labels(id),
      notes TEXT
    );
    CREATE INDEX albums_by_artist ON albums(artist_id, year DESC);
    CREATE INDEX albums_by_genre ON albums(genre);
    CREATE TABLE tracks (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL,
      album_id INTEGER REFERENCES albums(id), track_no INTEGER,
      seconds INTEGER, plays INTEGER, UNIQUE(album_id, track_no)
    );
    CREATE TABLE playlists (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT);
    CREATE TABLE playlist_tracks (
      playlist_id INTEGER REFERENCES playlists(id), track_id INTEGER REFERENCES tracks(id),
      position INTEGER, PRIMARY KEY (playlist_id, track_id)
    ) WITHOUT ROWID;
    CREATE VIEW album_catalog AS
      SELECT a.title, ar.name AS artist, a.year, a.genre, l.name AS label
      FROM albums a JOIN artists ar ON a.artist_id = ar.id
      LEFT JOIN labels l ON a.label_id = l.id;
    CREATE VIEW top_tracks AS
      SELECT t.title, a.title AS album, ar.name AS artist, t.plays
      FROM tracks t JOIN albums a ON a.id = t.album_id JOIN artists ar ON ar.id = a.artist_id
      ORDER BY t.plays DESC LIMIT 50;
  `);
  const insert = (table,n) => db.prepare('INSERT INTO '+table+' VALUES ('+Array(n).fill('?').join(',')+')');
  const artist = insert('artists',3), label = insert('labels',3);
  const album = insert('albums',9), track = insert('tracks',6);
  const playlist = insert('playlists',3), item = insert('playlist_tracks',3);
  artists.forEach(([name,city],i) => artist.run(i+1,name,city));
  ['Northlight','Echo Press','Paper Moon','Forma','Current Records'].forEach((name,i) =>
    label.run(i+1,name,1992+i*6));
  const genres = ['Ambient','Electronic','Jazz','Techno','Indie','Afrobeat','Latin','Folk','Classical','Soul','Pop','House'];
  const mixes = ['Vinyl','Digital','CD','Vinyl','Cassette','Digital','Vinyl'];
  let id = 0;
  titles.forEach((title,i) => {
    album.run(i+1,title,genres[i%12],2025-(i*7)%29,mixes[i%7],(999+100*((i*17+15)%24))/100,
      i%12+1,i%5+1,i%4 ? null : 'Recorded in '+artists[i%12][1]+'.\nFirst pressing, limited edition.');
    for (let n=1; n<=8+i%5; n++) {
      const name = n === 1 ? title : titles[(i*17+n*7)%titles.length]+' / '+n;
      track.run(++id,name,i+1,n,110+id*37%298,1234+id*21407%148300);
    }
  });
  ['Late Night','Morning Run','Slow Sunday','Focus','Road Trip'].forEach((name,i) => {
    playlist.run(i+1,name,i === 0 ? 'From dusk to dawn' : null);
    for (let j=1;j<=18;j++) item.run(i+1,(i*113+j*31)%id+1,j);
  });
  db.exec('COMMIT');
}
