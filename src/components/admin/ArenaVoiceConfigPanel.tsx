import React from 'react';
import { Armchair, Percent, AlertTriangle, CheckCircle2, Lock, ShieldAlert } from 'lucide-react';

export interface ArenaVoiceConfigPanelProps {
  useArenaVoice: boolean;
  onUseArenaVoiceChange: (val: boolean) => void;
  popularVoteWeight: string;
  onPopularVoteWeightChange: (val: string) => void;
  arenaVoiceWeight: string;
  onArenaVoiceWeightChange: (val: string) => void;
  chairsCount: number;
  onChairsCountChange: (count: number) => void;
  chairWeights: string[];
  onChairWeightChange: (index: number, val: string) => void;
  isLocked?: boolean;
  resultsPublished?: boolean;
  allowControlledOverride?: boolean;
  controlledOverrideEnabled?: boolean;
  onControlledOverrideToggle?: (val: boolean) => void;
  auditReason?: string;
  onAuditReasonChange?: (val: string) => void;
  disabled?: boolean;
}

export function validateArenaVoiceFormValues(params: {
  useArenaVoice: boolean;
  popularVoteWeight: string;
  arenaVoiceWeight: string;
  chairsCount: number;
  chairWeights: string[];
}): string | null {
  if (!params.useArenaVoice) {
    return null;
  }

  const pop = Number(params.popularVoteWeight);
  const arena = Number(params.arenaVoiceWeight);

  if (isNaN(pop) || pop <= 0 || pop >= 100) {
    return 'O peso do Voto Popular deve ser maior que 0% e menor que 100%.';
  }
  if (isNaN(arena) || arena <= 0 || arena >= 100) {
    return 'O peso do Arena Voice deve ser maior que 0% e menor que 100%.';
  }
  if (Math.abs(pop + arena - 100) > 0.01) {
    return `O peso do Voto Popular (${pop}%) e o peso do Arena Voice (${arena}%) devem totalizar exatamente 100%.`;
  }
  if (params.chairsCount < 1 || params.chairsCount > 5) {
    return 'A quantidade de cadeiras deve ser entre 1 e 5.';
  }

  for (let i = 0; i < params.chairsCount; i++) {
    const raw = params.chairWeights[i];
    if (raw === undefined || String(raw).trim() === '') {
      return `Informe o peso individual da Cadeira ${i + 1}.`;
    }
    const w = Number(raw);
    if (isNaN(w) || w <= 0) {
      return `O peso da Cadeira ${i + 1} deve ser um valor numérico positivo maior que zero.`;
    }
  }

  return null;
}

export const ArenaVoiceConfigPanel: React.FC<ArenaVoiceConfigPanelProps> = ({
  useArenaVoice,
  onUseArenaVoiceChange,
  popularVoteWeight,
  onPopularVoteWeightChange,
  arenaVoiceWeight,
  onArenaVoiceWeightChange,
  chairsCount,
  onChairsCountChange,
  chairWeights,
  onChairWeightChange,
  isLocked = false,
  resultsPublished = false,
  allowControlledOverride = false,
  controlledOverrideEnabled = false,
  onControlledOverrideToggle,
  auditReason = '',
  onAuditReasonChange,
  disabled = false,
}) => {
  const inputsDisabled = disabled || resultsPublished || (isLocked && !controlledOverrideEnabled);

  const popNum = Number(popularVoteWeight || 0);
  const arenaNum = Number(arenaVoiceWeight || 0);
  const sumWeights = popNum + arenaNum;
  const isSumValid = !isNaN(sumWeights) && Math.abs(sumWeights - 100) < 0.01 && popNum > 0 && arenaNum > 0;

  const activeChairWeights = chairWeights.slice(0, chairsCount).map((w) => Number(w || 0));
  const totalChairWeights = activeChairWeights.reduce((acc, w) => acc + (isNaN(w) || w < 0 ? 0 : w), 0);

  return (
    <div className="space-y-4 p-4 rounded-2xl bg-arena-black/80 border border-arena-border">
      {/* Pergunta Obrigatória */}
      <div className="space-y-2.5">
        <label className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white">
          <Armchair className="w-4 h-4 text-arena-gold shrink-0" />
          <span>Este evento utilizará o Arena Voice com as cadeiras?</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={inputsDisabled}
            onClick={() => onUseArenaVoiceChange(false)}
            className={`p-3 rounded-xl border text-left transition-all ${
              !useArenaVoice
                ? 'bg-emerald-500/15 border-emerald-500/60 text-white shadow-sm'
                : 'bg-arena-card border-arena-border text-gray-400 hover:border-white/20'
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <div className="text-xs font-black flex items-center justify-between">
              <span>Não, utilizar somente Voto Popular</span>
              {!useArenaVoice && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
            </div>
            <p className="text-[10px] text-gray-400 mt-1">
              Modelo clássico de votação exclusiva do público com critérios personalizados.
            </p>
          </button>

          <button
            type="button"
            disabled={inputsDisabled}
            onClick={() => onUseArenaVoiceChange(true)}
            className={`p-3 rounded-xl border text-left transition-all ${
              useArenaVoice
                ? 'bg-arena-red/15 border-arena-red/60 text-white shadow-sm'
                : 'bg-arena-card border-arena-border text-gray-400 hover:border-white/20'
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <div className="text-xs font-black flex items-center justify-between">
              <span>Sim, utilizar Arena Voice</span>
              {useArenaVoice && <CheckCircle2 className="w-4 h-4 text-arena-red shrink-0" />}
            </div>
            <p className="text-[10px] text-gray-400 mt-1">
              Combina cadeiras com pesos individuais ao Voto Popular em um pódio unificado.
            </p>
          </button>
        </div>
      </div>

      {/* Trava de Integridade após início de votos/cadeiras */}
      {resultsPublished && (
        <div className="p-3 rounded-xl bg-arena-red/10 border border-arena-red/40 text-arena-red text-[11px] flex items-start gap-2">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Os resultados deste evento já estão publicados. Oculte a publicação no Telão antes de realizar alterações estruturais nas regras de pontuação.
          </span>
        </div>
      )}

      {!resultsPublished && isLocked && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-[11px] space-y-2.5">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-amber-300">
                Configuração Protegida por Integridade Histórica
              </strong>
              <span className="text-gray-300 leading-relaxed block mt-0.5">
                Já existem votos do público ou marcações de cadeiras registrados neste evento. Alterar pesos ou a quantidade de cadeiras agora altera retroativamente a classificação.
              </span>
            </div>
          </div>

          {allowControlledOverride && onControlledOverrideToggle && (
            <div className="pt-2 border-t border-amber-500/20 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={controlledOverrideEnabled}
                  onChange={(e) => onControlledOverrideToggle(e.target.checked)}
                  className="rounded border-amber-500/50 bg-arena-black text-amber-400 focus:ring-0"
                />
                <span className="font-bold text-amber-300">
                  Habilitar Operação Administrativa Controlada (com Auditoria e Recálculo Integral)
                </span>
              </label>

              {controlledOverrideEnabled && onAuditReasonChange && (
                <input
                  type="text"
                  value={auditReason}
                  onChange={(e) => onAuditReasonChange(e.target.value)}
                  placeholder="Motivo da alteração controlada para registro de auditoria (obrigatório)"
                  className="w-full bg-arena-black border border-amber-500/40 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-amber-400"
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Configurações Detalhadas quando Arena Voice = SIM */}
      {useArenaVoice && (
        <div className="space-y-4 pt-3 border-t border-arena-border/60 animate-fade-in">
          {/* 1. Pesos: Voto Popular + Arena Voice = 100% */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                <Percent className="w-3.5 h-3.5 text-arena-gold" />
                Distribuição dos Pesos (Total = 100%)
              </span>
              <span
                className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                  isSumValid
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : 'bg-arena-red/15 text-arena-red border-arena-red/40'
                }`}
              >
                Soma: {isNaN(sumWeights) ? '0' : sumWeights}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-emerald-400 mb-1">
                  Peso do Voto Popular (%) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  step="any"
                  disabled={inputsDisabled}
                  value={popularVoteWeight}
                  onChange={(e) => onPopularVoteWeightChange(e.target.value)}
                  placeholder="Ex: 60"
                  className="w-full bg-arena-card border border-arena-border rounded-xl px-3 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-emerald-400 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-arena-red mb-1">
                  Peso do Arena Voice (%) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  step="any"
                  disabled={inputsDisabled}
                  value={arenaVoiceWeight}
                  onChange={(e) => onArenaVoiceWeightChange(e.target.value)}
                  placeholder="Ex: 40"
                  className="w-full bg-arena-card border border-arena-border rounded-xl px-3 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-arena-red disabled:opacity-60"
                />
              </div>
            </div>

            {!isSumValid && (
              <p className="text-[11px] text-arena-red flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Os dois pesos devem ser maiores que 0% e totalizar exatamente 100%.</span>
              </p>
            )}
          </div>

          {/* 2. Quantidade de Cadeiras (1 a 5) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-300">
              Quantidade de Cadeiras (1 a 5) *
            </label>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={inputsDisabled}
                  onClick={() => onChairsCountChange(num)}
                  className={`py-2 rounded-xl text-xs font-black font-mono border transition-all ${
                    chairsCount === num
                      ? 'bg-arena-gold text-black border-arena-gold shadow-sm'
                      : 'bg-arena-card border-arena-border text-gray-300 hover:border-white/30'
                  } disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  {num} {num === 1 ? 'Cadeira' : 'Cadeiras'}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Pesos Individuais Dinâmicos das Cadeiras Selecionadas */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
                Peso Individual de Cada Cadeira
              </span>
              <span className="text-[11px] font-mono text-arena-gold font-bold">
                Soma das cadeiras: {totalChairWeights}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {Array.from({ length: chairsCount }).map((_, idx) => {
                const wVal = Number(chairWeights[idx] || 0);
                const invalidWeight =
                  chairWeights[idx] === undefined ||
                  String(chairWeights[idx]).trim() === '' ||
                  isNaN(wVal) ||
                  wVal <= 0;
                const share =
                  totalChairWeights > 0 && !invalidWeight ? (wVal / totalChairWeights) * 100 : 0;

                return (
                  <div
                    key={idx}
                    className={`p-2.5 rounded-xl bg-arena-card border ${
                      invalidWeight ? 'border-arena-red/60' : 'border-arena-border'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-white">
                        Cadeira {idx + 1} — Peso *
                      </label>
                      {!invalidWeight && (
                        <span className="text-[10px] font-mono text-gray-400">
                          {share.toFixed(1).replace('.', ',')}%
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      disabled={inputsDisabled}
                      value={chairWeights[idx] ?? ''}
                      onChange={(e) => onChairWeightChange(idx, e.target.value)}
                      placeholder="Ex: 20"
                      className="w-full bg-arena-black border border-arena-border rounded-lg px-2.5 py-1.5 text-xs text-white font-mono font-bold focus:outline-none focus:border-arena-gold disabled:opacity-60"
                    />
                  </div>
                );
              })}
            </div>

            <p className="text-[10px] text-gray-500">
              Os pesos individuais definem a participação de cada cadeira dentro da pontuação do Arena Voice ({arenaNum || 0}%). Cadeiras que não viram não redistribuem peso.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default ArenaVoiceConfigPanel;
