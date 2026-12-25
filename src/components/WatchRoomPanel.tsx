import React, { useState, useEffect, useRef } from "react";
import { PlayerState, Enemy, RemotePlayer, GameLog, LevelConfig } from "../types";
import { LEVELS } from "../utils/levelGenerator";
import { 
  Eye, 
  Tv, 
  Map, 
  Users, 
  MessageSquare, 
  LogOut, 
  Play, 
  Heart, 
  Shield, 
  Trophy, 
  Target, 
  ShieldAlert,
  Activity,
  Copy,
  Check
} from "lucide-react";
import RaycasterScreen from "./RaycasterScreen";

interface WatchRoomPanelProps {
  otherPlayers: RemotePlayer[];
  customRoomId: string;
  logs: GameLog[];
  onSendMessage: (msg: string) => void;
  onJoinAsPlayer: () => void;
  onExitToIntro: () => void;
  isReloading: boolean;
  scanlines: boolean;
  reticle: string;
}

export default function WatchRoomPanel({
  otherPlayers,
  customRoomId,
  logs,
  onSendMessage,
  onJoinAsPlayer,
  onExitToIntro,
  isReloading,
  scanlines,
  reticle,
}: WatchRoomPanelProps) {
  const [selectedPeerId, setSelectedPeerId] = useState<string>("");
  const [feedType, setFeedType] = useState<"3D" | "MAP">("3D");
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Auto-select the first available player if none selected
  useEffect(() => {
    const activePeers = otherPlayers.filter(p => !p.isSpectator);
    if (activePeers.length > 0) {
      if (!selectedPeerId || !activePeers.some(p => p.id === selectedPeerId)) {
        setSelectedPeerId(activePeers[0].id);
      }
    } else {
      setSelectedPeerId("");
    }
  }, [otherPlayers, selectedPeerId]);

  // Auto-scroll chat logs
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const activePeers = otherPlayers.filter(p => !p.isSpectator);
  const spectators = otherPlayers.filter(p => p.isSpectator);
  const selectedPeer = activePeers.find(p => p.id === selectedPeerId);

  // Fallback map grid
  const selectedLevelId = selectedPeer?.levelId || "facility";
  const activeLevel = LEVELS[selectedLevelId] || LEVELS.facility;

  // Construct simulated player state from selected peer data for 3D viewport rendering
  const simulatedPlayer: PlayerState | null = selectedPeer ? {
    x: selectedPeer.x,
    y: selectedPeer.y,
    dirX: selectedPeer.dirX,
    dirY: selectedPeer.dirY,
    planeX: -selectedPeer.dirY * 0.66,
    planeY: selectedPeer.dirX * 0.66,
    angle: selectedPeer.angle,
    health: selectedPeer.health,
    maxHealth: 100,
    shield: 40, // Standard display value
    maxShield: 100,
    score: selectedPeer.score,
    kills: selectedPeer.kills,
    currentWeaponIndex: selectedPeer.currentWeaponIndex,
    weapons: [
      { id: "pistol", name: "Plasma Pistol", ammo: 99, maxAmmo: 99, damage: 15, range: 10, fireRate: 200, recoil: 4, burstSize: 1, sound: "pistol", emoji: "🔫", accuracy: 0.05 },
      { id: "shotgun", name: "Flak Shotgun", ammo: 8, maxAmmo: 8, damage: 35, range: 6, fireRate: 800, recoil: 15, burstSize: 5, sound: "shotgun", emoji: "💥", accuracy: 0.18 },
      { id: "plasma", name: "Pulse Rifle", ammo: 40, maxAmmo: 40, damage: 20, range: 12, fireRate: 110, recoil: 6, burstSize: 1, sound: "plasma", emoji: "⚡", accuracy: 0.07 },
    ],
    isFiring: selectedPeer.isFiring,
    fireTimer: 0,
    isTakingDamage: selectedPeer.health < 30, // simulated flash
    damageTimer: selectedPeer.health < 30 ? 5 : 0,
    currentLevelId: selectedPeer.levelId,
  } : null;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(customRoomId);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleChatSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const input = form.elements.namedItem("chatMessage") as HTMLInputElement;
    const msg = input.value.trim();
    if (msg) {
      onSendMessage(msg);
      input.value = "";
    }
  };

  return (
    <div className="flex-1 w-full flex flex-col font-mono text-slate-100 gap-5 select-none animate-[fade-in_0.3s_ease-out]">
      
      {/* Watch Room Dashboard Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-cyan-500/20 pb-4 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-cyan-400 animate-ping" />
            <h2 className="text-sm md:text-base font-extrabold text-white uppercase tracking-wider flex items-center gap-1.5">
              🛰️ TACTICAL MONITOR: ROOM [{customRoomId.toUpperCase()}]
            </h2>
          </div>
          <p className="text-[10px] text-slate-400 leading-normal mt-1">
            Real-time sensory telemetry uplink and remote drone visual synchronization module active.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Share Code Indicator */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[10px] gap-2">
            <span className="text-slate-500 uppercase font-bold">ACCESS CODE:</span>
            <span className="text-cyan-400 font-bold">{customRoomId.toUpperCase()}</span>
            <button 
              onClick={handleCopyCode} 
              className="text-slate-400 hover:text-white cursor-pointer transition-colors"
              title="Copy Room Code"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            onClick={onExitToIntro}
            className="flex items-center gap-1.5 border border-slate-800 bg-slate-950 hover:bg-slate-900 text-slate-400 hover:text-white text-[10px] uppercase font-bold tracking-wider py-1.5 px-3 rounded cursor-pointer transition-all duration-150"
          >
            <LogOut className="w-3.5 h-3.5" />
            DISCONNECT
          </button>
        </div>
      </div>

      {/* Main Grid Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        
        {/* Left/Main Column: Video Viewport & Map Feed */}
        <div className="lg:col-span-8 flex flex-col justify-between bg-slate-900/30 border border-slate-900 rounded-xl p-4 md:p-5 shadow-inner">
          
          {/* Source Selector Tab */}
          <div className="flex justify-between items-center mb-4 select-none flex-wrap gap-2">
            <div className="flex items-center gap-2 bg-slate-950 p-1 rounded-lg border border-slate-900">
              <button
                onClick={() => setFeedType("3D")}
                className={`flex items-center gap-1.5 py-1 px-3 text-[10px] font-bold uppercase rounded cursor-pointer transition-all ${
                  feedType === "3D"
                    ? "bg-cyan-950/60 border border-cyan-800/40 text-cyan-450 shadow-[0_0_8px_rgba(6,182,212,0.15)]"
                    : "text-slate-500 hover:text-slate-350"
                }`}
              >
                <Tv className="w-3.5 h-3.5" />
                DRONE VISOR LINK
              </button>
              <button
                onClick={() => setFeedType("MAP")}
                className={`flex items-center gap-1.5 py-1 px-3 text-[10px] font-bold uppercase rounded cursor-pointer transition-all ${
                  feedType === "MAP"
                    ? "bg-cyan-950/60 border border-cyan-800/40 text-cyan-450 shadow-[0_0_8px_rgba(6,182,212,0.15)]"
                    : "text-slate-500 hover:text-slate-350"
                }`}
              >
                <Map className="w-3.5 h-3.5" />
                TACTICAL RADAR GRID
              </button>
            </div>

            <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-cyan-500 animate-pulse" />
              <span>FEED STATUS: <span className="text-emerald-400 font-bold">LIVE STREAM</span></span>
            </div>
          </div>

          {/* Core Telemetry Canvas Wrapper */}
          <div className="w-full aspect-[4/3] rounded-lg bg-slate-950 border border-slate-900 flex flex-col items-center justify-center relative overflow-hidden">
            
            {/* Visual Scanline Effect overlay */}
            <div className="absolute inset-0 pointer-events-none z-40 bg-[linear-gradient(rgba(18,16,16,0)_50%,_rgba(0,0,0,0.25)_50%),_linear-gradient(90deg,_rgba(255,0,0,0.06),_rgba(0,255,0,0.02),_rgba(0,0,255,0.06))] bg-[length:100%_4px,_6px_100%] opacity-40" />

            {activePeers.length === 0 ? (
              <div className="text-center p-6 space-y-3 z-10">
                <div className="h-12 w-12 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-cyan-500 animate-pulse">
                  <Eye className="w-6 h-6" />
                </div>
                <h3 className="text-xs uppercase font-extrabold text-slate-300 tracking-wider">
                  WAITING FOR ACTIVE OPERATIVES
                </h3>
                <p className="text-[10px] text-slate-500 max-w-xs mx-auto leading-relaxed">
                  No active Marine squads are currently in the sector. Distribute Room Access Code <span className="text-cyan-400 font-bold">{customRoomId.toUpperCase()}</span> to squad mates to connect.
                </p>
              </div>
            ) : !selectedPeer ? (
              <div className="text-center p-6 space-y-2 z-10">
                <h3 className="text-xs uppercase font-extrabold text-slate-300">
                  NO AGENT SOURCE HIGHLIGHTED
                </h3>
                <p className="text-[10px] text-slate-500">
                  Select a connected squad member below to link telemetry sensors.
                </p>
              </div>
            ) : feedType === "3D" && simulatedPlayer ? (
              /* Simulated 3D drone visor camera projection */
              <div className="absolute inset-0 w-full h-full">
                <div className="absolute top-2 left-2 z-20 bg-slate-950/80 border border-slate-800/80 rounded px-2 py-1 text-[9px] uppercase font-bold flex items-center gap-1.5 text-cyan-450 shadow-md">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-cyan-450 animate-ping" />
                  VISOR LINK: {selectedPeer.name.toUpperCase()}
                </div>
                
                <div className="absolute top-2 right-2 z-20 bg-slate-950/80 border border-slate-800/80 rounded px-2 py-1 text-[8px] uppercase font-bold flex items-center gap-2 text-slate-400 shadow-md">
                  <span>LEVEL: {selectedPeer.levelId.toUpperCase()}</span>
                  <span>SCORE: {selectedPeer.score}</span>
                </div>

                <RaycasterScreen
                  player={simulatedPlayer}
                  enemies={[]} // Spectators only render environmental frames or simple representations
                  particles={[]}
                  level={activeLevel}
                  scanlines={scanlines}
                  reticle={reticle}
                  otherPlayers={activePeers.filter(p => p.id !== selectedPeer.id)}
                  onFire={() => {}}
                  gameState="PLAYING"
                  onAdvanceLevel={() => {}}
                  onResetLevel={() => {}}
                  onExitToIntro={() => {}}
                  isReloading={selectedPeer.isFiring}
                />
              </div>
            ) : (
              /* Expanded high-tech 2D map tracker screen */
              <div className="absolute inset-0 w-full h-full p-4 flex flex-col justify-between items-center z-10 bg-slate-950/95">
                <div className="w-full flex items-center justify-between border-b border-slate-900 pb-2 mb-2 text-[10px] text-slate-400 font-bold">
                  <span className="text-cyan-500 uppercase">🛰️ HOLO-GRID VECTOR ANALYSIS</span>
                  <span>SECTOR: {selectedLevelId.toUpperCase()}</span>
                </div>

                <div className="flex-1 flex items-center justify-center w-full max-h-[70%]">
                  {/* Holographic Arena Map */}
                  <div className="relative aspect-square h-full max-h-[220px] bg-slate-950/50 rounded-lg border-2 border-cyan-900/30 overflow-hidden flex flex-col gap-[1px] p-1 shadow-[0_0_20px_rgba(6,182,212,0.1)]">
                    {activeLevel.wallGrid.map((row, r) => (
                      <div key={`spectate-row-${r}`} className="flex flex-1 gap-[1px]">
                        {row.map((cell, c) => {
                          let cellClass = "bg-slate-950/10";
                          let title = "Path";

                          if (cell === 1 || cell === 2 || cell === 3) {
                            cellClass = "bg-slate-900/60 border-[0.5px] border-slate-850/40";
                            title = "Wall";
                          } else if (cell === 4) {
                            cellClass = "bg-cyan-500/20 border border-cyan-500/40 animate-pulse";
                            title = "Exit Gate";
                          }

                          // Selected peer placement
                          const isSelectedPeerCell = Math.floor(selectedPeer.x) === c && Math.floor(selectedPeer.y) === r;

                          // Other active players on this coordinate
                          const otherPeersHere = activePeers.filter(
                            (p) => p.id !== selectedPeer.id && p.levelId === selectedLevelId && Math.floor(p.x) === c && Math.floor(p.y) === r
                          );

                          return (
                            <div key={`spectate-col-${c}`} className="flex-1 aspect-square relative" title={title}>
                              <div className={`w-full h-full transition-all duration-150 ${cellClass}`} />

                              {/* Other squad mates tracker */}
                              {otherPeersHere.length > 0 && !isSelectedPeerCell && (
                                <div 
                                  className="absolute inset-0.5 rounded-full animate-pulse z-20 flex items-center justify-center text-[6px] font-bold text-white shadow-sm border border-black"
                                  style={{ backgroundColor: otherPeersHere[0].color }}
                                  title={otherPeersHere[0].name}
                                />
                              )}

                              {/* Exit Gate pulsator */}
                              {cell === 4 && (
                                <div className="absolute inset-1 rounded-full bg-cyan-500 animate-ping opacity-75 z-10" />
                              )}

                              {/* Highlighted core Selected Peer Indicator */}
                              {isSelectedPeerCell && (
                                <div className="absolute inset-0 flex items-center justify-center z-30">
                                  <div 
                                    className="w-3 h-3 rounded-full border border-black flex items-center justify-center shadow-[0_0_6px_var(--accent-color)] relative"
                                    style={{ backgroundColor: selectedPeer.color }}
                                  >
                                    <span className="absolute -top-4 text-[6px] font-bold bg-slate-950 border border-slate-800 px-0.5 rounded text-white whitespace-nowrap">
                                      {selectedPeer.name.substring(0,6)}
                                    </span>
                                    {/* Vision field pointer */}
                                    <div
                                      className="w-1.5 h-1.5 border-t border-r border-black rotate-[45deg] origin-center"
                                      style={{
                                        transform: `rotate(${selectedPeer.angle + Math.PI / 4}rad) translate(-0.5px, 0.5px)`,
                                      }}
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tactical Legend info */}
                <div className="w-full flex items-center justify-center gap-6 text-[8.5px] border-t border-slate-900 pt-2 text-slate-500 font-mono">
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full border border-black" style={{ backgroundColor: selectedPeer.color }} />
                    <span className="text-white font-bold">LINKED VISOR ({selectedPeer.name})</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded bg-cyan-500/30 border border-cyan-400/40 animate-pulse" />
                    <span>LIFT GATE (EXIT)</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 border border-black animate-ping" />
                    <span>SQUAD MATES</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Row inside Viewport block: SQUAD CHANNELS (Active visual peers selector bar) */}
          <div className="mt-4">
            <span className="text-[9px] uppercase font-extrabold text-slate-500 tracking-wider mb-2 block">
              📺 SELECT COGNITIVE STREAM CHANNEL
            </span>
            <div className="flex gap-2 overflow-x-auto pb-1 select-none">
              {activePeers.length === 0 ? (
                <div className="text-[10px] text-slate-600 italic">No feeds available.</div>
              ) : (
                activePeers.map((peer) => {
                  const isSelected = peer.id === selectedPeerId;
                  return (
                    <button
                      key={`channel-${peer.id}`}
                      onClick={() => setSelectedPeerId(peer.id)}
                      className={`flex items-center gap-2 py-1.5 px-3 rounded text-[10px] font-bold uppercase border cursor-pointer transition-all ${
                        isSelected
                          ? "bg-cyan-950/80 border-cyan-500 text-cyan-300 shadow-md"
                          : "bg-slate-950 border-slate-900 text-slate-400 hover:text-slate-300 hover:border-slate-800"
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: peer.color }} />
                      <span>{peer.name}</span>
                      <span className="text-[8px] bg-slate-900 text-slate-500 px-1 py-0.5 rounded border border-slate-850">
                        {peer.levelId.toUpperCase()}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Squad Metrics, Chat Transceiver, Drop-in Call-to-action */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          
          {/* Tactical Action Drop-In Alert */}
          <div className="bg-gradient-to-r from-cyan-950/70 to-slate-950/60 border border-cyan-500/30 rounded-xl p-4 shadow-md text-center space-y-3 relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-24 h-24 rounded-full bg-cyan-500/5 blur-2xl pointer-events-none" />
            
            <div className="flex items-center gap-1.5 justify-center">
              <ShieldAlert className="w-4 h-4 text-cyan-400 animate-pulse" />
              <span className="text-[9px] text-cyan-400 font-extrabold uppercase tracking-widest">DEPLOYMENT INTERRUPT LINK</span>
            </div>

            <h3 className="text-xs font-bold text-white uppercase tracking-wider leading-snug">
              READY TO ENGAGE ROGUE DRONES?
            </h3>
            <p className="text-[9.5px] text-slate-400 leading-normal">
              Inject your bio-grid signature into the mainframe to deploy as a combatant and fight alongside the squad.
            </p>

            <button
              onClick={onJoinAsPlayer}
              className="w-full flex items-center justify-center gap-1.5 bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold uppercase py-2 text-xs tracking-wider rounded transition-all duration-150 cursor-pointer border border-cyan-800 shadow-[0_0_12px_rgba(6,182,212,0.2)]"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              DEPLOY INTO ARENA
            </button>
          </div>

          {/* Squad Roster & Telemetry Panel */}
          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-slate-900 pb-2">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-cyan-450" />
                SQUAD ROSTER ({activePeers.length + spectators.length + 1})
              </span>
              <span className="text-[8px] bg-slate-950 text-cyan-500 border border-slate-800 px-1 py-0.5 rounded font-bold uppercase">
                CO-OP
              </span>
            </div>

            <div className="space-y-2 max-h-[140px] overflow-y-auto pr-1">
              {/* Me (as Spectator) */}
              <div className="flex items-center justify-between text-[10px] bg-slate-950/60 border border-slate-900 p-1.5 rounded-lg">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span className="text-slate-200 font-bold">ME (TACTICAL RECON)</span>
                </div>
                <span className="text-[8px] bg-cyan-950 text-cyan-400 font-bold px-1 py-0.5 rounded uppercase">
                  SPECTATOR
                </span>
              </div>

              {/* Other Active Marines */}
              {activePeers.map((peer) => (
                <div key={`roster-${peer.id}`} className="flex flex-col bg-slate-950/30 border border-slate-900/50 p-2 rounded-lg gap-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full shadow-sm" style={{ backgroundColor: peer.color }} />
                      <span className="text-white font-bold">{peer.name}</span>
                    </div>
                    <span className="text-[8.5px] text-slate-500 uppercase">
                      SECTOR: {peer.levelId.toUpperCase()}
                    </span>
                  </div>

                  {/* Health and Shield Micro bars */}
                  <div className="grid grid-cols-2 gap-2 text-[9px] text-slate-400">
                    <div className="flex items-center gap-1">
                      <Heart className="w-3 h-3 text-rose-500 shrink-0" />
                      <div className="flex-1 h-1.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                        <div 
                          className="h-full bg-rose-500" 
                          style={{ width: `${Math.max(0, Math.min(100, peer.health))}%` }} 
                        />
                      </div>
                      <span className="text-[8.5px] font-bold min-w-[22px] text-right">{peer.health}%</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <Trophy className="w-3 h-3 text-amber-500 shrink-0" />
                      <span className="text-[8.5px] font-bold text-amber-400">SCORE: {peer.score}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[8px] text-slate-500 mt-0.5 pt-1 border-t border-slate-950">
                    <span>🏆 SLAYED DROIDS: {peer.kills}</span>
                    <span className={peer.isFiring ? "text-cyan-400 font-bold animate-pulse" : ""}>
                      {peer.isFiring ? "💥 OUTBOUND MUNITIONS" : "🛰️ LINK ACTIVE"}
                    </span>
                  </div>
                </div>
              ))}

              {/* Other Spectators */}
              {spectators.map((spec) => (
                <div key={`roster-spec-${spec.id}`} className="flex items-center justify-between text-[10px] bg-slate-950/40 border border-slate-950 p-1.5 rounded-lg italic text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                    <span>{spec.name}</span>
                  </div>
                  <span className="text-[7.5px] border border-slate-850 px-1 py-0.5 rounded text-slate-500 uppercase">
                    WATCHER
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Tactical Chat Transceiver Channel */}
          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-4 flex flex-col justify-between flex-1 min-h-[180px]">
            
            <div className="border-b border-slate-900 pb-2 mb-2 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-cyan-450 animate-pulse" />
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                TACTICAL CHAT TERMINAL
              </span>
            </div>

            {/* Chat Messages Scrolling log */}
            <div className="flex-1 overflow-y-auto space-y-2 text-[9.5px] pr-1 max-h-[140px] mb-2 font-mono scrollbar-thin select-text">
              {logs.map((log) => {
                let colorClass = "text-slate-400";
                if (log.type === "combat") colorClass = "text-rose-400 font-medium";
                if (log.type === "kill") colorClass = "text-yellow-400 font-bold bg-yellow-950/15 px-1 py-0.5 rounded";
                if (log.type === "system") colorClass = "text-cyan-400 font-semibold";
                if (log.type === "health") colorClass = "text-emerald-400";
                if (log.type === "ammo") colorClass = "text-amber-400";
                if (log.type === "level") colorClass = "text-cyan-300 font-extrabold uppercase tracking-wide border-b border-cyan-950 pb-0.5";
                if (log.type === "chat") colorClass = "text-indigo-200";

                return (
                  <div key={log.id} className="flex flex-col gap-0.5 border-l border-slate-800 pl-1.5 py-0.5">
                    <div className="flex items-center justify-between text-[8px] text-slate-600">
                      <span>{log.timestamp}</span>
                    </div>
                    <span className={`${colorClass} leading-normal`}>{log.message}</span>
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* Submit transceiver message */}
            <form onSubmit={handleChatSubmit} className="flex gap-2">
              <input
                name="chatMessage"
                type="text"
                placeholder="TYPE TACTICAL DIRECTIVE..."
                maxLength={60}
                autoComplete="off"
                className="bg-slate-950 border border-slate-900 rounded px-2 py-1.5 text-[10px] text-white placeholder-slate-600 flex-1 focus:outline-none focus:border-cyan-500/50"
              />
              <button
                type="submit"
                className="bg-cyan-950/80 border border-cyan-800/40 hover:bg-cyan-900 text-cyan-400 hover:border-cyan-500 px-3 py-1.5 text-[9px] font-bold rounded uppercase whitespace-nowrap cursor-pointer transition-colors"
              >
                SEND
              </button>
            </form>
          </div>

        </div>

      </div>

    </div>
  );
}
