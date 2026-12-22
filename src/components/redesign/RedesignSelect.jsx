import React, { useState, useRef, useEffect } from 'react';
import '../../styles/custom-select.css';

const CustomSelect = ({
  options = [],
  value,
  onChange,
  id,
  name,
  disabled = false,
  placeholder = 'Select an option',
  dropUp = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  const selectedOption = options.find((opt) => String(opt.value) === String(value)) || null;

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleToggle = () => {
    if (!disabled) setIsOpen((prev) => !prev);
  };

  const handleSelect = (optionValue) => {
    onChange?.({ target: { name, value: optionValue } });
    setIsOpen(false);
  };

  return (
    <div
      className={['custom-select-container', 'tt-dd', isOpen ? 'open' : '', disabled ? 'disabled' : '', dropUp ? 'drop-up' : '', className].filter(Boolean).join(' ')}
      ref={containerRef}
      id={id}
    >
      <button
        type="button"
        className="custom-select-trigger tt-dd-btn"
        onClick={handleToggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="custom-select-value">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="custom-select-icon tt-dd-chev">
          <i className={`fa-solid fa-chevron-down ${isOpen ? 'rotated' : ''}`} aria-hidden="true" />
        </span>
      </button>

      <div className="custom-select-dropdown tt-dd-menu" role="listbox">
        {options.map((option) => {
          const isSelected = String(option.value) === String(value) && !option.disabled;
          if (option.disabled) {
            return (
              <div key={String(option.value)} className="custom-select-option disabled-option tt-dd-group" role="presentation">
                {option.label}
              </div>
            );
          }
          return (
            <button
              key={String(option.value)}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`custom-select-option tt-dd-item ${isSelected ? 'selected sel' : ''}`}
              onClick={() => handleSelect(option.value)}
            >
              <span>{option.label}</span>
              {isSelected && <i className="fa-solid fa-check check-icon" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default CustomSelect;
