import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ActivityFeedV2 from './tableV2/ActivityFeedV2';
import { useRoundReviews } from '../hooks/useRoundReviews';

const ActivityFeed = ({ serverUrl, user }) => {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState(null);
    const [filters, setFilters] = useState({
        status: 'completed',
        gameMode: 'all'
    });
    // `append` distinguishes the two paging idioms: desktop swaps pages in place,
    // the v2 mobile feed appends via "Load more".
    const [page, setPage] = useState({ number: 1, append: false });
    const [totalPages, setTotalPages] = useState(1);

    const currentPage = page.number;

    // Only the newest request may write: a slow answer for the previous filter
    // would otherwise land on (or append to) the list now on screen.
    const latestRequest = useRef(0);

    const fetchActivityFeed = useCallback(async () => {
        const request = ++latestRequest.current;
        const isCurrent = () => request === latestRequest.current;
        if (page.append) {
            setLoadingMore(true);
        } else {
            setLoading(true);
        }
        try {
            const params = new URLSearchParams({
                page: page.number,
                limit: 20,
                status: filters.status,
                ...(filters.gameMode !== 'all' && { gameMode: filters.gameMode })
            });

            const response = await fetch(`${serverUrl}/api/activity?${params}`);
            if (!response.ok) throw new Error('Failed to fetch activity feed');

            const data = await response.json();
            if (!isCurrent()) return;
            const fetched = data.games || [];
            setGames(prev => (page.append ? [...prev, ...fetched] : fetched));
            setTotalPages(data.pagination?.totalPages || 1);
            setError(null);
        } catch (err) {
            console.error('Error fetching activity feed:', err);
            if (isCurrent()) setError('Failed to load activity feed');
        } finally {
            if (isCurrent()) {
                setLoading(false);
                setLoadingMore(false);
            }
        }
    }, [serverUrl, filters, page]);

    useEffect(() => {
        fetchActivityFeed();
    }, [fetchActivityFeed]);

    const { reviews, loadReview } = useRoundReviews(serverUrl);

    // Filter changes always restart at page 1 with a fresh list.
    const applyFilters = (next) => {
        setFilters(next);
        setPage({ number: 1, append: false });
    };

    return (
        <ActivityFeedV2
            games={games}
            filters={filters}
            onSetFilters={applyFilters}
            loading={loading}
            loadingMore={loadingMore}
            error={error}
            hasMore={currentPage < totalPages}
            onLoadMore={() => setPage({ number: currentPage + 1, append: true })}
            onRetry={fetchActivityFeed}
            reviews={reviews}
            onExpandGame={loadReview}
            onReviewGame={(gameId) => navigate(`/review/${gameId}`)}
            // Tab root: the persistent tab bar is the way out, no arrow.
            onBack={null}
            username={user?.username}
            isGuest={user?.isGuest}
        />
    );
};

export default ActivityFeed;