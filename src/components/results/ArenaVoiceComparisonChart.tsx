import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ProjectScoringResult } from '@/utils/scoring';
import { Armchair, Trophy } from 'lucide-react';

interface ArenaVoiceComparisonChartProps {
  projects: ProjectScoringResult[];
  popularVoteWeight: number;
  arenaVoiceWeight: number;
  chairsCount: number;
}

export const ArenaVoiceComparisonChart: React.FC<ArenaVoiceComparisonChartProps> = ({
  projects,
  popularVoteWeight,
  arenaVoiceWeight,
  chairsCount,
}) => {
  const data = useMemo(() => {
    return projects
      .filter((p) => p.hasEvaluations)
      .map((p) => ({
        name: p.name.length > 20 ? `${p.name.substring(0, 18)}...` : p.name,
        fullName: p.name,
        'Voto Popular': Number((p.rawPoints ?? 0).toFixed(2)),
        'Arena Voice': Number((p.rawArenaVoicePoints ?? 0).toFixed(2)),
        finalScore: Number((p.rawFinalScore ?? 0).toFixed(2)),
        turnedChairs: p.turnedChairsCount,
      }));
  }, [projects]);

  if (data.length === 0) {
    return (
      <div className="bg-arena-card border border-arena-border rounded-2xl p-8 text-center text-gray-400">
        <Trophy className="w-8 h-8 mx-auto text-gray-600 mb-2" />
        <p className="text-sm font-semibold">
          Nenhuma pontuação combinada registrada para comparação gráfica até o momento.
        </p>
      </div>
    );
  }

  const CustomScoreTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const row = payload[0]?.payload;
      return (
        <div className="bg-arena-card/95 border border-arena-border backdrop-blur-md p-3.5 rounded-xl shadow-2xl text-xs space-y-1.5 min-w-[220px]">
          <p className="font-extrabold text-white border-b border-arena-border/60 pb-1">
            {row?.fullName || label}
          </p>
          <div className="flex justify-between items-center text-[11px] text-emerald-400">
            <span>Voto Popular ({popularVoteWeight}%):</span>
            <span className="font-mono font-bold">{Number(row['Voto Popular']).toFixed(1).replace('.', ',')} pts</span>
          </div>
          <div className="flex justify-between items-center text-[11px] text-arena-red">
            <span>Arena Voice ({arenaVoiceWeight}%):</span>
            <span className="font-mono font-bold">{Number(row['Arena Voice']).toFixed(1).replace('.', ',')} pts</span>
          </div>
          <div className="flex justify-between items-center text-[11px] text-gray-300">
            <span>Cadeiras Viradas:</span>
            <span className="font-mono font-bold">
              {row.turnedChairs} / {chairsCount}
            </span>
          </div>
          <div className="flex justify-between items-center text-xs text-arena-gold font-black border-t border-arena-border/60 pt-1.5 mt-1">
            <span>Nota Final:</span>
            <span className="font-mono">{Number(row.finalScore).toFixed(1).replace('.', ',')} pts</span>
          </div>
        </div>
      );
    }
    return null;
  };

  const CustomChairsTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const row = payload[0]?.payload;
      return (
        <div className="bg-arena-card/95 border border-arena-border backdrop-blur-md p-3 rounded-xl shadow-2xl text-xs space-y-1 min-w-[190px]">
          <p className="font-extrabold text-white border-b border-arena-border/60 pb-1">
            {row?.fullName || label}
          </p>
          <div className="flex justify-between items-center text-[11px] text-arena-gold">
            <span>Cadeiras que Viraram:</span>
            <span className="font-mono font-bold">
              {row.turnedChairs} de {chairsCount}
            </span>
          </div>
          <div className="flex justify-between items-center text-[11px] text-arena-red">
            <span>Pontuação Arena Voice:</span>
            <span className="font-mono font-bold">
              {Number(row['Arena Voice']).toFixed(1).replace('.', ',')} pts
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Gráfico 1: Composição Ponderada da Nota Final */}
      <div className="bg-arena-card border border-arena-border rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="border-b border-arena-border/50 pb-3">
          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Trophy className="w-5 h-5 text-arena-gold" />
            Composição da Nota Final (Escala 0 a 100)
          </h3>
          <p className="text-xs text-gray-400">
            Voto Popular ({popularVoteWeight}%) + Arena Voice ({arenaVoiceWeight}%) por projeto.
          </p>
        </div>

        <div className="h-72 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 10, left: -15, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
              <XAxis
                dataKey="name"
                stroke="#6b7280"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                tickLine={{ stroke: '#374151' }}
              />
              <YAxis
                domain={[0, 100]}
                stroke="#6b7280"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                tickLine={{ stroke: '#374151' }}
              />
              <Tooltip content={<CustomScoreTooltip />} />
              <Legend
                wrapperStyle={{ paddingTop: 10, fontSize: 11 }}
                formatter={(value) => <span className="text-gray-300 font-medium">{value}</span>}
              />
              <Bar dataKey="Voto Popular" stackId="total" fill="#10B981" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Arena Voice" stackId="total" fill="#F20524" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Gráfico 2: Quantidade de Cadeiras Viradas por Projeto */}
      <div className="bg-arena-card border border-arena-border rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="border-b border-arena-border/50 pb-3">
          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Armchair className="w-5 h-5 text-arena-red" />
            Cadeiras Viradas por Projeto
          </h3>
          <p className="text-xs text-gray-400">
            Quantidade de cadeiras que viraram de {chairsCount} cadeira(s) configurada(s).
          </p>
        </div>

        <div className="h-72 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 10, left: -15, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
              <XAxis
                dataKey="name"
                stroke="#6b7280"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                tickLine={{ stroke: '#374151' }}
              />
              <YAxis
                domain={[0, Math.max(1, chairsCount)]}
                allowDecimals={false}
                stroke="#6b7280"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                tickLine={{ stroke: '#374151' }}
              />
              <Tooltip content={<CustomChairsTooltip />} />
              <Legend
                wrapperStyle={{ paddingTop: 10, fontSize: 11 }}
                formatter={(value) => <span className="text-gray-300 font-medium">{value}</span>}
              />
              <Bar
                dataKey="turnedChairs"
                name="Cadeiras Viradas"
                fill="#FFC400"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default ArenaVoiceComparisonChart;
