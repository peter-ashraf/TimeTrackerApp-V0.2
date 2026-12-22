import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useGlassPrefs } from '../utils/glassPrefs';
import LiquidMenu from './LiquidMenu';
import { useUserPreferences } from '../context/UserPreferencesContext';
import RedesignSelect from './redesign/RedesignSelect';
import '../styles/custom-select.css';

const ClassicCustomSelect = ({
    options = [],
    value,
    onChange,
    id,
    name,
    disabled = false,
    placeholder = 'Select an option',
    dropUp = false
}) => {
    const { enabled: glassEnabled } = useGlassPrefs();
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);

    const selectedOption = options.find(opt => String(opt.value) === String(value)) || null;

    // Handle outside click to close (Solid mode)
    useEffect(() => {
        if (glassEnabled) return undefined;
        const handleOutsideClick = (event) => {
            if (containerRef.current && !containerRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [glassEnabled]);

    const handleToggle = () => {
        if (!disabled) setIsOpen(!isOpen);
    };

    const handleSelect = (optionValue) => {
        onChange({ target: { name, value: optionValue } });
        setIsOpen(false);
    };

    const menuItems = useMemo(
        () =>
            options.map((option) => ({
                id: String(option.value),
                label: option.label,
                disabled: Boolean(option.disabled),
                selected: String(option.value) === String(value) && !option.disabled,
                onSelect: () => handleSelect(option.value),
            })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [options, value, name],
    );

    if (glassEnabled) {
        return (
            <div
                className={`custom-select-container custom-select-container--glass ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''}`}
                id={id}
            >
                <LiquidMenu
                    open={isOpen}
                    onOpenChange={setIsOpen}
                    disabled={disabled}
                    matchTriggerWidth
                    ariaLabel={placeholder}
                    items={menuItems}
                    className="lg-select-menu-wrap"
                    renderTrigger={({ open, triggerProps }) => (
                        <button
                            type="button"
                            className={`custom-select-trigger lg-select-trigger ${open ? 'is-open' : ''}`}
                            {...triggerProps}
                        >
                            <span className="custom-select-value">
                                {selectedOption ? selectedOption.label : placeholder}
                            </span>
                            <span className="custom-select-icon">
                                <i className={`fa-solid fa-chevron-down ${open ? 'rotated' : ''}`}></i>
                            </span>
                        </button>
                    )}
                />
            </div>
        );
    }

    return (
        <div
            className={`custom-select-container ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''} ${dropUp ? 'drop-up' : ''}`}
            ref={containerRef}
            id={id}
        >
            <div
                className="custom-select-trigger"
                onClick={handleToggle}
                tabIndex={disabled ? -1 : 0}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleToggle();
                    }
                }}
            >
                <span className="custom-select-value">
                    {selectedOption ? selectedOption.label : placeholder}
                </span>
                <span className="custom-select-icon">
                    <i className={`fa-solid fa-chevron-down ${isOpen ? 'rotated' : ''}`}></i>
                </span>
            </div>

            <div className="custom-select-dropdown">
                {options.map((option) => (
                    <div
                        key={option.value}
                        className={`custom-select-option ${String(option.value) === String(value) ? 'selected' : ''} ${option.disabled ? 'disabled-option' : ''}`}
                        onClick={(e) => {
                            if (option.disabled) {
                                e.stopPropagation();
                                return;
                            }
                            handleSelect(option.value);
                        }}
                    >
                        {option.label}
                        {String(option.value) === String(value) && !option.disabled && (
                            <i className="fa-solid fa-check check-icon"></i>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

const CustomSelect = (props) => {
    const { appStyle } = useUserPreferences();
    if (appStyle && appStyle !== "classic") return <RedesignSelect {...props} />;
    return <ClassicCustomSelect {...props} />;
};

export default CustomSelect;
