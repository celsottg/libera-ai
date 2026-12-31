import { useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';

export type HeaderLink = { to: string; label: string; external?: boolean };

type Props = {
  home: string;
  links?: readonly HeaderLink[];
  usuario?: string;
  onSair?: () => void;
  onCurrentPage?: () => void;
  compact?: boolean;
};

export function Cabecalho({
  home,
  links = [],
  usuario,
  onSair,
  onCurrentPage,
  compact = false,
}: Props) {
  const navId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const [menuLocation, setMenuLocation] = useState<string>();
  const aberto = menuLocation === location.key;
  const showMenu = !compact && links.length > 0;

  return (
    <header
      className={`cabecalho${compact ? ' cabecalho-compacto' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && aberto) {
          setMenuLocation(undefined);
          menuButton.current?.focus();
        }
      }}
    >
      <NavLink to={home} end className="marca">
        Libera Aí
      </NavLink>
      {(usuario || showMenu) && (
        <div className="cabecalho-identidade">
          {usuario && (
            <span className="cabecalho-nome" title={usuario}>
              {usuario}
            </span>
          )}
          {showMenu && (
            <button
              className="cabecalho-menu"
              type="button"
              aria-expanded={aberto}
              aria-controls={navId}
              ref={menuButton}
              onClick={() => setMenuLocation(aberto ? undefined : location.key)}
            >
              Menu
            </button>
          )}
        </div>
      )}
      {links.length > 0 && (
        <nav
          className="cabecalho-nav"
          id={navId}
          aria-label="Principal"
          data-open={aberto}
        >
          {links.map(({ to, label, external }) =>
            external ? (
              <a key={to} href={to}>
                {label}
              </a>
            ) : (
              <NavLink
                key={to}
                to={to}
                end
                caseSensitive
                onClick={(event) => {
                  setMenuLocation(undefined);
                  if (
                    location.pathname === to &&
                    !event.defaultPrevented &&
                    event.button === 0 &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    onCurrentPage?.();
                  }
                }}
              >
                {label}
              </NavLink>
            ),
          )}
          {onSair && (
            <button type="button" onClick={onSair}>
              Sair
            </button>
          )}
        </nav>
      )}
      {onSair && links.length === 0 && (
        <button className="cabecalho-sair" type="button" onClick={onSair}>
          Sair
        </button>
      )}
    </header>
  );
}
