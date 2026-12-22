import React from 'react';

/**
 * Lightweight styled button preserving the legacy LiquidButton prop interface.
 */
function LiquidButton({
  variant = 'secondary',
  size = 'sm',
  className = '',
  style,
  children,
  type = 'button',
  ...rest
}) {
  return (
    <button
      type={type}
      className={['tt-btn', `tt-btn--${variant}`, `tt-btn--${size}`, className]
        .filter(Boolean)
        .join(' ')}
      style={style}
      {...rest}
    >
      {children}
    </button>
  );
}

export default LiquidButton;
