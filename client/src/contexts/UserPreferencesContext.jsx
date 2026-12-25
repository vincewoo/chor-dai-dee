import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { setSoundEnabled as applySoundEnabled, setSoundVolume as applySoundVolume } from '../utils/sounds';

const UserPreferencesContext = createContext();

// Determine API URL based on environment
const API_URL = import.meta.env.VITE_SERVER_URL || (import.meta.env.PROD ? window.location.origin : 'http://localhost:3000');

export const useUserPreferences = () => {
    const context = useContext(UserPreferencesContext);
    if (!context) {
        throw new Error('useUserPreferences must be used within a UserPreferencesProvider');
    }
    return context;
};

export const UserPreferencesProvider = ({ children, user }) => {
    const [fourColorMode, setFourColorMode] = useState(() => {
        const saved = localStorage.getItem('fourColorMode');
        return saved === 'true';
    });

    const [pusoyMode, setPusoyMode] = useState(() => {
        const saved = localStorage.getItem('pusoyMode');
        return saved === 'true';
    });

    const [autoPass, setAutoPass] = useState(() => {
        const saved = localStorage.getItem('autoPass');
        return saved === 'true';
    });

    // The owl coach: hint-on-request plus a note on your own mistakes. Off by
    // default — it is an assist, so it has to be asked for.
    const [coachEnabled, setCoachEnabled] = useState(() => {
        const saved = localStorage.getItem('coachEnabled');
        return saved === 'true';
    });

    const [voiceChatEnabled, setVoiceChatEnabled] = useState(() => {
        const saved = localStorage.getItem('voiceChatEnabled');
        return saved !== 'false'; // Default to true
    });

    const [soundEnabled, setSoundEnabled] = useState(() => {
        const saved = localStorage.getItem('soundEnabled');
        return saved !== 'false'; // Default to on
    });

    const [soundVolume, setSoundVolume] = useState(() => {
        const saved = parseFloat(localStorage.getItem('soundVolume'));
        return Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 0.6;
    });

    const [reducedMotion, setReducedMotion] = useState(() => {
        const saved = localStorage.getItem('reducedMotion');
        if (saved === 'true') return true;
        if (saved === 'false') return false;
        // No stored override: default to the OS setting.
        return typeof window !== 'undefined' && window.matchMedia
            ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
            : false;
    });

    const [isLoading, setIsLoading] = useState(false);
    // The account whose saved preferences are the ones in state. Until this
    // matches the signed-in account, what is in state is this *device's*
    // settings, and saving them would overwrite the account's own -- which is
    // what used to happen on every sign-in, and after any failed load.
    const [syncedAccountId, setSyncedAccountId] = useState(null);
    // What the account is known to hold. The first pass after a load only
    // records it: echoing a load back could undo a change made meanwhile on
    // another device.
    const savedPreferences = useRef({ accountId: null, body: null });

    // Load preferences from server when user logs in (skip for guests)
    useEffect(() => {
        if (user?.id && !user?.isGuest) {
            let cancelled = false;
            // Syncing from an external system (the preferences API) — the
            // loading flag + fetched data are the intended effect payload.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setIsLoading(true);
            fetch(`${API_URL}/api/preferences/${user.id}`)
                .then(res => {
                    if (!res.ok) throw new Error(`Preferences request failed (${res.status})`);
                    return res.json();
                })
                .then(data => {
                    if (!cancelled) {
                        setFourColorMode(data.fourColorMode);
                        setAutoPass(data.autoPass);
                        if (data.coachEnabled !== undefined) {
                            setCoachEnabled(data.coachEnabled);
                        }
                        if (data.pusoyMode !== undefined) {
                            setPusoyMode(data.pusoyMode);
                        }
                        if (data.voiceChatEnabled !== undefined) {
                            setVoiceChatEnabled(data.voiceChatEnabled);
                        }
                        // null until the account has a saved choice: keep the OS default.
                        if (typeof data.reducedMotion === 'boolean') {
                            setReducedMotion(data.reducedMotion);
                        }
                        if (data.soundEnabled !== undefined) {
                            setSoundEnabled(data.soundEnabled);
                        }
                        if (data.soundVolume !== undefined) {
                            setSoundVolume(data.soundVolume);
                        }
                        setSyncedAccountId(user.id);
                        // Also update localStorage
                        localStorage.setItem('fourColorMode', data.fourColorMode);
                        localStorage.setItem('autoPass', data.autoPass);
                        if (data.coachEnabled !== undefined) {
                            localStorage.setItem('coachEnabled', data.coachEnabled);
                        }
                        if (data.pusoyMode !== undefined) {
                            localStorage.setItem('pusoyMode', data.pusoyMode);
                        }
                        if (data.voiceChatEnabled !== undefined) {
                            localStorage.setItem('voiceChatEnabled', data.voiceChatEnabled);
                        }
                        if (typeof data.reducedMotion === 'boolean') {
                            localStorage.setItem('reducedMotion', data.reducedMotion);
                        }
                        if (data.soundEnabled !== undefined) {
                            localStorage.setItem('soundEnabled', data.soundEnabled);
                        }
                        if (data.soundVolume !== undefined) {
                            localStorage.setItem('soundVolume', data.soundVolume);
                        }
                    }
                })
                .catch(err => {
                    console.error('Error loading preferences:', err);
                    // Keep localStorage values on error
                })
                .finally(() => {
                    if (!cancelled) {
                        setIsLoading(false);
                    }
                });
            return () => {
                cancelled = true;
            };
        }
    }, [user?.id]);

    // Save preferences to server when they change (skip for guests)
    useEffect(() => {
        if (user?.id && !user?.isGuest && !isLoading && syncedAccountId === user.id) {
            const body = JSON.stringify({ fourColorMode, pusoyMode, autoPass, coachEnabled, voiceChatEnabled, reducedMotion, soundEnabled, soundVolume });
            const saved = savedPreferences.current;
            const changed = saved.accountId === user.id && saved.body !== body;
            savedPreferences.current = { accountId: user.id, body };
            if (changed) {
                fetch(`${API_URL}/api/preferences/${user.id}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                }).catch(err => console.error('Error saving preferences:', err));
            }
        }

        // Also save to localStorage
        localStorage.setItem('fourColorMode', fourColorMode);
        localStorage.setItem('pusoyMode', pusoyMode);
        localStorage.setItem('autoPass', autoPass);
        localStorage.setItem('coachEnabled', coachEnabled);
        localStorage.setItem('voiceChatEnabled', voiceChatEnabled);
        localStorage.setItem('reducedMotion', reducedMotion);
        localStorage.setItem('soundEnabled', soundEnabled);
        localStorage.setItem('soundVolume', soundVolume);
    }, [fourColorMode, pusoyMode, autoPass, coachEnabled, voiceChatEnabled, reducedMotion, soundEnabled, soundVolume, user?.id, isLoading, syncedAccountId]);

    // Mirror sound settings into the audio engine, which keeps its own state so
    // that playSound() callers don't have to thread preferences through props.
    useEffect(() => {
        applySoundEnabled(soundEnabled);
    }, [soundEnabled]);

    useEffect(() => {
        applySoundVolume(soundVolume);
    }, [soundVolume]);

    const toggleFourColorMode = () => {
        setFourColorMode(prev => !prev);
    };

    const togglePusoyMode = () => {
        setPusoyMode(prev => !prev);
    };

    const toggleAutoPass = () => {
        setAutoPass(prev => !prev);
    };

    const toggleCoach = () => {
        setCoachEnabled(prev => !prev);
    };

    const toggleVoiceChat = () => {
        setVoiceChatEnabled(prev => !prev);
    };

    const toggleReducedMotion = () => {
        setReducedMotion(prev => !prev);
    };

    const toggleSound = () => {
        setSoundEnabled(prev => !prev);
    };


    return (
        <UserPreferencesContext.Provider value={{
            fourColorMode,
            pusoyMode,
            autoPass,
            coachEnabled,
            voiceChatEnabled,
            reducedMotion,
            soundEnabled,
            soundVolume,
            toggleFourColorMode,
            togglePusoyMode,
            toggleAutoPass,
            toggleCoach,
            toggleVoiceChat,
            toggleReducedMotion,
            toggleSound,
            setAutoPass,
            setReducedMotion,
            setSoundEnabled,
            setSoundVolume,
            isLoading
        }}>
            {children}
        </UserPreferencesContext.Provider>
    );
};
