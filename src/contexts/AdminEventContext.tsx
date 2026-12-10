import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { EventDocument, EventSettings } from '@/types';
import { EventService } from '@/services/eventService';
import { SettingsService } from '@/services/settingsService';
import { useAdminAuth } from '@/hooks/useAdminAuth';

export interface AdminEventContextType {
  currentEventId: string | null;
  currentEvent: EventDocument | null;
  currentEventSettings: EventSettings | null;
  useArenaVoice: boolean;
  userEventRole: 'superadmin' | 'admin' | 'operator' | null;
  isEventAdmin: boolean;
  isEventOperator: boolean;
  isLoadingEvent: boolean;
  authorizationError: string | null;
  clearAuthorizationError: () => void;
  selectEvent: (eventId: string) => Promise<boolean>;
  clearSelectedEvent: () => void;
  refreshCurrentEvent: () => Promise<void>;
}

const STORAGE_KEY = 'arena_voice_admin_selected_event_id';

export const AdminEventContext = createContext<AdminEventContextType | undefined>(undefined);

export const AdminEventProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const { adminUser, role, isAuthenticated } = useAdminAuth();

  // Inicializa o evento selecionado a partir do localStorage
  const [currentEventId, setCurrentEventId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(STORAGE_KEY) || null;
    }
    return null;
  });

  const [currentEvent, setCurrentEvent] = useState<EventDocument | null>(null);
  const [currentEventSettings, setCurrentEventSettings] = useState<EventSettings | null>(null);
  const [userEventRole, setUserEventRole] = useState<'superadmin' | 'admin' | 'operator' | null>(() => {
    if (role === 'superadmin') return 'superadmin';
    return null;
  });
  const [isLoadingEvent, setIsLoadingEvent] = useState<boolean>(false);
  const [authorizationError, setAuthorizationError] = useState<string | null>(null);

  const isEventAdmin = role === 'superadmin' || userEventRole === 'superadmin' || userEventRole === 'admin';
  const isEventOperator = !isEventAdmin && userEventRole === 'operator';
  const useArenaVoice = Boolean(currentEventSettings?.useArenaVoice);

  const clearAuthorizationError = useCallback(() => {
    setAuthorizationError(null);
  }, []);

  // Monitora configurações do evento ativo em tempo real (incluindo flag useArenaVoice)
  useEffect(() => {
    if (!currentEventId || !isAuthenticated) {
      setCurrentEventSettings(null);
      return;
    }

    const unsub = SettingsService.subscribeToSettings(
      currentEventId,
      (settings) => setCurrentEventSettings(settings),
      (err) => console.warn('[AdminEventContext] Aviso settings:', err?.message)
    );

    return () => unsub();
  }, [currentEventId, isAuthenticated]);

  // Monitora e valida autorização do evento atual em tempo real via Supabase
  useEffect(() => {
    if (!currentEventId) {
      setCurrentEvent(null);
      setCurrentEventSettings(null);
      setUserEventRole(null);
      setIsLoadingEvent(false);
      return;
    }

    if (!isAuthenticated || !adminUser?.uid) {
      return;
    }

    let isCancelled = false;
    setIsLoadingEvent(true);

    const validateAndSubscribe = async () => {
      // 1. Validação estrita no Supabase: o usuário possui acesso a este evento?
      const hasAccess = await EventService.hasUserEventAccess(
        currentEventId,
        adminUser.uid,
        role || undefined
      );

      if (isCancelled) return;

      if (!hasAccess) {
        // Acesso revogado ou inexistente!
        console.warn(`[AdminEventContext] Acesso revogado ao evento ${currentEventId} para ${adminUser.email}`);
        setCurrentEventId(null);
        setCurrentEvent(null);
        setUserEventRole(null);
        if (typeof window !== 'undefined') {
          localStorage.removeItem(STORAGE_KEY);
        }
        setIsLoadingEvent(false);
        setAuthorizationError('Acesso revogado: Você não possui autorização para gerenciar este evento.');
        navigate('/admin/eventos', { replace: true });
        return;
      }

      // 2. Determina o papel específico do usuário neste evento
      const effRole = await EventService.getUserEventRole(
        currentEventId,
        adminUser.uid,
        role || undefined
      );
      if (!isCancelled) {
        setUserEventRole(effRole || (role === 'superadmin' ? 'superadmin' : 'operator'));
      }

      // 3. Escuta o evento em tempo real
      const unsub = EventService.subscribeToCurrentEvent(
        currentEventId,
        (eventDoc) => {
          if (isCancelled) return;
          setIsLoadingEvent(false);
          if (eventDoc) {
            setCurrentEvent(eventDoc);
          } else {
            // Se o evento foi excluído do banco, limpa imediatamente a seleção
            setCurrentEvent(null);
            setCurrentEventId(null);
            setUserEventRole(null);
            if (typeof window !== 'undefined') {
              localStorage.removeItem(STORAGE_KEY);
            }
          }
        },
        (err) => {
          if (isCancelled) return;
          setIsLoadingEvent(false);
          console.warn('Erro ao carregar evento no contexto:', err.message);
        }
      );

      return unsub;
    };

    let cleanupPromise = validateAndSubscribe();

    return () => {
      isCancelled = true;
      cleanupPromise.then((unsub) => {
        if (typeof unsub === 'function') unsub();
      });
    };
  }, [currentEventId, isAuthenticated, adminUser?.uid, role, navigate]);

  // Ação: Entrar em um evento com validação prévia de permissão
  const selectEvent = useCallback(
    async (eventId: string): Promise<boolean> => {
      if (!eventId) return false;

      setAuthorizationError(null);

      if (adminUser?.uid) {
        const hasAccess = await EventService.hasUserEventAccess(
          eventId,
          adminUser.uid,
          role || undefined
        );

        if (!hasAccess) {
          setAuthorizationError('Acesso negado: Você não possui permissão para acessar este evento.');
          return false;
        }

        const effRole = await EventService.getUserEventRole(
          eventId,
          adminUser.uid,
          role || undefined
        );
        setUserEventRole(effRole || (role === 'superadmin' ? 'superadmin' : 'operator'));
      }

      setCurrentEventId(eventId);
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, eventId);
      }
      return true;
    },
    [adminUser?.uid, role]
  );

  // Ação: Trocar de evento (retorna para Meus Eventos)
  const clearSelectedEvent = useCallback(() => {
    setCurrentEventId(null);
    setCurrentEvent(null);
    setUserEventRole(null);
    setAuthorizationError(null);
    if (typeof window !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
    navigate('/admin/eventos');
  }, [navigate]);

  // Atualização manual do evento
  const refreshCurrentEvent = useCallback(async () => {
    if (!currentEventId) return;
    try {
      const [doc, st] = await Promise.all([
        EventService.getEventById(currentEventId),
        SettingsService.getSettings(currentEventId),
      ]);
      if (doc) setCurrentEvent(doc);
      if (st) setCurrentEventSettings(st);
    } catch (err) {
      console.warn('Erro ao atualizar dados do evento:', err);
    }
  }, [currentEventId]);

  return (
    <AdminEventContext.Provider
      value={{
        currentEventId,
        currentEvent,
        currentEventSettings,
        useArenaVoice,
        userEventRole,
        isEventAdmin,
        isEventOperator,
        isLoadingEvent,
        authorizationError,
        clearAuthorizationError,
        selectEvent,
        clearSelectedEvent,
        refreshCurrentEvent,
      }}
    >
      {children}
    </AdminEventContext.Provider>
  );
};

export const useAdminEvent = (): AdminEventContextType => {
  const context = useContext(AdminEventContext);
  if (!context) {
    throw new Error('useAdminEvent deve ser utilizado dentro de um AdminEventProvider');
  }
  return context;
};

export default AdminEventContext;
