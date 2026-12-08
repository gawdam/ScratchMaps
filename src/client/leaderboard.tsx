type Entry = {
  rank: number;
  username: string;
  score: number;
  isOwn: boolean;
} & ({ timeTaken: number; games?: never } | { games: number; timeTaken?: never });

type Props = {
  top: Entry[];
  own: Entry | null;
  kind: 'daily' | 'global';
};

const formatTime = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export const LeaderboardTable = ({ top, own, kind }: Props) => {
  const rows = [...top, ...(own && own.rank > 5 ? [own] : [])];
  return <div className="leaderboard-table-wrap"><table className="leaderboard-table">
    <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Score</th><th scope="col">{kind === 'daily' ? 'Time' : 'Games'}</th></tr></thead>
    <tbody>{rows.map((entry) => <tr key={entry.rank} className={`${entry.isOwn ? 'daily-leaderboard-own' : ''}${entry.rank > 5 ? ' daily-leaderboard-you' : ''}`}>
      <td className="score-number">#{entry.rank.toLocaleString()}</td>
      <td title={entry.isOwn && entry.rank > 5 ? 'You' : entry.username}>{entry.isOwn && entry.rank > 5 ? 'You' : entry.username === '[deleted]' ? entry.username : `u/${entry.username}`}</td>
      <td className="score-number">{entry.score.toLocaleString()}</td>
      <td className="score-number">{entry.timeTaken !== undefined ? formatTime(entry.timeTaken) : entry.games.toLocaleString()}</td>
    </tr>)}</tbody>
  </table></div>;
};
