import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import ArchetypeDialog from './ArchetypeDialog';
import LeaderboardV2 from './tableV2/LeaderboardV2';

const API_BASE = import.meta.env.VITE_SERVER_URL || (import.meta.env.PROD ? '' : 'http://localhost:3000');

const Leaderboard = ({ user }) => {
    const [mode, setMode] = useState('short');
    const [sortBy, setSortBy] = useState('rating');
    const [minGames, setMinGames] = useState(0);
    const [leaderboardData, setLeaderboardData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showArchetypeDialog, setShowArchetypeDialog] = useState(false);
    const [selectedArchetype, setSelectedArchetype] = useState(null);
    const navigate = useNavigate();

    useEffect(() => {
        let current = true;
        fetchLeaderboard(() => current);
        return () => { current = false; };
    }, [mode, sortBy, minGames]);

    const handleArchetypeClick = (archetype) => {
        setSelectedArchetype(archetype);
        setShowArchetypeDialog(true);
    };

    // `isCurrent` goes false once the filters move on, so a slow answer to the
    // previous tab cannot overwrite the one now on screen.
    const fetchLeaderboard = async (isCurrent) => {
        setLoading(true);
        setError('');
        try {
            const leaderboardRes = await axios.get(
                `${API_BASE}/api/leaderboard?mode=${mode}&sortBy=${sortBy}&limit=100&minGames=${minGames}`
            );
            if (isCurrent()) setLeaderboardData(leaderboardRes.data);
        } catch (err) {
            if (isCurrent()) setError(err.response?.data?.error || 'Failed to load leaderboard');
        } finally {
            if (isCurrent()) setLoading(false);
        }
    };

    if (!user) {
        navigate('/');
        return null;
    }

    return (
        <>
            <LeaderboardV2
                data={leaderboardData}
                mode={mode}
                onSetMode={setMode}
                user={user}
                loading={loading}
                error={error}
                // Tab root: the persistent tab bar is the way out, no arrow.
                onBack={null}
                onPlayerClick={(username) => navigate(`/stats/${username}?mode=${mode}`)}
                sortBy={sortBy}
                onSetSortBy={setSortBy}
                minGames={minGames}
                onSetMinGames={setMinGames}
                onArchetypeClick={handleArchetypeClick}
            />
            <ArchetypeDialog
                isOpen={showArchetypeDialog}
                onClose={() => setShowArchetypeDialog(false)}
                archetype={selectedArchetype}
            />
        </>
    );
};

export default Leaderboard;
