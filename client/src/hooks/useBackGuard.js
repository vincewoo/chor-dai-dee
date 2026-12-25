import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Turns the browser's Back button (or a phone's back gesture) into a question
 * while `active`: `onBack` is called and the player stays on the page.
 *
 * Browsers offer no way to cancel a Back, and the router's own blocker needs a
 * data router, which this app does not use. So a second history entry for the
 * same URL is stacked on the page: Back lands on the first one, which renders
 * the same screen, and the second is put straight back.
 *
 * Once inactive the extra entry must not cost the player a dead press, so Back
 * then carries on through it.
 */
export function useBackGuard(active, onBack) {
    const { pathname } = useLocation();
    const latest = useRef({ active, onBack });
    useEffect(() => { latest.current = { active, onBack }; });

    useEffect(() => {
        // Back can land between the render and this effect; the page left behind
        // must not leave a guard on the one that follows.
        if (!active || window.location.pathname !== pathname) return;
        // Survives a reload with the page, so check before stacking another.
        if (!window.history.state?.backGuard) stackGuard();
    }, [active, pathname]);

    useEffect(() => {
        const handlePop = () => {
            // Gone somewhere else, or forward onto the guard: nothing to do.
            if (window.location.pathname !== pathname || window.history.state?.backGuard) return;
            if (latest.current.active) {
                stackGuard();
                latest.current.onBack();
            } else {
                window.history.back();
            }
        };
        window.addEventListener('popstate', handlePop);
        return () => window.removeEventListener('popstate', handlePop);
    }, [pathname]);
}

// The router keeps its own bookkeeping in history.state, so carry it over.
function stackGuard() {
    window.history.pushState({ ...window.history.state, backGuard: true }, '');
}

export default useBackGuard;
