import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { memo } from 'react';
import HandCardFaceV2 from './HandCardFaceV2';
import { displaySuit } from '../../utils/suitLens';

const SUIT_NAMES = { D: 'Diamonds', C: 'Clubs', H: 'Hearts', S: 'Spades' };

// v2 hand card: overlapping white face with accent selection raise + deuce dot.
// Keeps the useSortable id scheme (`rank-suit`) for drag-and-drop reordering.
const SortableHandCardV2 = ({
    card, isSelected, onToggle, index, marginLeft, width, height, acc, fourColor, pusoyMode, typeScale,
}) => {
    const {
        attributes, listeners, setNodeRef, transform, transition, isDragging,
    } = useSortable({
        id: `${card.rank}-${card.suit}`,
        transition: { duration: 150, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' },
    });

    const wrapperStyle = {
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? undefined : (transition || 'margin-left .2s cubic-bezier(.4,0,.2,1)'),
        zIndex: isDragging ? 50 : 'auto',
        marginLeft: index === 0 ? 0 : marginLeft,
        touchAction: 'none',
        opacity: isDragging ? 0.5 : 1,
        flexShrink: 0,
    };

    return (
        <div
            ref={setNodeRef}
            style={wrapperStyle}
            {...attributes}
            {...listeners}
            // dnd-kit's attributes make this a focusable button, but only as a
            // drag handle: it has no name, no state, and a description telling
            // people to press space to drag, which needs a keyboard sensor the
            // table does not register. Selecting is what the button does.
            aria-label={`${card.rank} of ${SUIT_NAMES[displaySuit(card.suit, pusoyMode)]}`}
            aria-pressed={isSelected}
            aria-describedby={undefined}
            aria-roledescription={undefined}
            onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onToggle(card);
            }}
        >
            <HandCardFaceV2
                card={card}
                isSelected={isSelected}
                width={width}
                height={height}
                acc={acc}
                fourColor={fourColor}
                pusoyMode={pusoyMode}
                typeScale={typeScale}
                onClick={() => onToggle(card)}
            />
        </div>
    );
};

export default memo(SortableHandCardV2);
