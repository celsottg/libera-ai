import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';

export type HeaderLink = {
  to: string;
  label: string;
  external?: boolean;
  secaoAtual?: boolean;
  state?: unknown;
};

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
  const sairId = `${navId}-sair`;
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
      id={sairId}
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
      {showMenu && (
        <button
          className="cabecalho-menu"
          type="button"
          aria-expanded={aberto}
          aria-controls={onSair ? `${navId} ${sairId}` : navId}
          ref={menuButton}
          onClick={() => setMenuLocation(aberto ? undefined : location.key)}
        >
          Menu
        </button>
      )}
      {links.length > 0 && (
        <nav
          className="cabecalho-nav"
          id={navId}
          aria-label="Principal"
          data-open={aberto}
        >
          {links.map(({ to, label, external, state, secaoAtual }) =>
            external ? (
              <a key={to} href={to}>
                {label}
              </a>
            ) : secaoAtual ? (
              <Link
                to={to}
                key={to}
                aria-current="true"
                onClick={() => setMenuLocation(undefined)}
              >
                {label}
              </Link>
            ) : (
              <NavLink
                key={to}
                to={to}
                state={state}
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
        </nav>
      )}
      {usuario && (
        <span className="cabecalho-nome" title={usuario}>
          {usuario}
        </span>
      )}
      {sair}
    </header>
  );
}
