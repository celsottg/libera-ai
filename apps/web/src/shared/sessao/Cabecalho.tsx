import { useId, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';

export type HeaderLink = { to: string; label: string; external?: boolean };

type Props = {
  home?: string;
  links?: readonly HeaderLink[];
  usuario?: string;
  onSair?: () => void;
  saindo?: boolean;
  onCurrentPage?: () => void;
  compact?: boolean;
};

export function Cabecalho({
  home,
  links = [],
  usuario,
  onSair,
  saindo = false,
  onCurrentPage,
  compact = false,
}: Props) {
  const navId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const sairButton = useRef<HTMLButtonElement>(null);
  const sairLocation = useRef<string>(undefined);
  const [menuLocation, setMenuLocation] = useState<string>();
  const aberto = menuLocation === location.key;
  const showMenu = !compact && links.length > 0;

  useLayoutEffect(() => {
    if (!saindo && sairLocation.current === location.key) {
      sairLocation.current = undefined;
      sairButton.current?.focus();
    }
  }, [location.key, saindo]);

  const sair = onSair && (
    <button
      className="cabecalho-sair"
      type="button"
      ref={sairButton}
      disabled={saindo}
      aria-busy={saindo || undefined}
      onClick={() => {
        sairLocation.current = location.key;
        onSair();
      }}
    >
      {saindo ? 'Saindo…' : 'Sair'}
    </button>
  );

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
      {home ? (
        <NavLink to={home} end className="marca">
          Libera Aí
        </NavLink>
      ) : (
        <span className="marca">Libera Aí</span>
      )}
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
                    location.pathname === to.split('?')[0] &&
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
          {sair}
        </nav>
      )}
      {links.length === 0 && sair}
    </header>
  );
}
