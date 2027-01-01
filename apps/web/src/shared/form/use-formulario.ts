import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import {
  ApiError,
  GENERIC_ERROR,
  isCancellation,
  type FieldError,
} from '../api/error';
import { useContextoSessao } from '../sessao/sessao-context';
import { useEspera } from './use-espera';

const mensagens: Record<FieldError['codigo'], string> = {
  CAMPO_INVALIDO: 'Confira este campo.',
  FORA_DA_FAIXA: 'O valor está fora do limite permitido.',
  SENHA_EXCEDE_BYTES: 'A senha deve ter até 72 bytes.',
  REFERENCIA_EXPIRADA: 'A referência expirou.',
};

type Options<Input extends FieldValues, Output extends FieldValues> = {
  form: UseFormReturn<Input, unknown, Output>;
  fields: readonly Path<Input>[];
  send: (data: Output, signal: AbortSignal) => Promise<void>;
  onFailure?: (error: ApiError) => boolean;
  onWaitEnd?: () => void;
  onStart?: () => void;
  responseFocus?: () => HTMLElement | null;
};

export function useFormulario<
  Input extends FieldValues,
  Output extends FieldValues,
>({
  form,
  fields,
  send,
  onFailure,
  onWaitEnd,
  onStart,
  responseFocus,
}: Options<Input, Output>) {
  const { actionsBlocked } = useContextoSessao();
  const submission = useRef(false);
  const pending = useRef<AbortController>(null);
  const focus = useRef<HTMLElement | Path<Input> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [limitWithoutWait, setLimitWithoutWait] = useState(false);
  const wait = useEspera(onWaitEnd);
  const locked = busy || actionsBlocked;
  const submitDisabled = locked || wait.seconds > 0;

  useLayoutEffect(() => () => pending.current?.abort(), []);
  // Uma resposta rápida pode registrar um novo alvo sem mudar o bloqueio entre renders.
  useLayoutEffect(() => {
    if (locked || !focus.current) return;
    const target = focus.current;
    if (target instanceof HTMLElement && target.matches(':disabled')) return;
    focus.current = null;
    const submit = responseFocus?.();
    const ativo = document.activeElement;
    const focoPerdido = !ativo || ativo === document.body;
    if (submit && !focoPerdido && !submit.closest('form')?.contains(ativo))
      return;

    if (typeof target === 'string') form.setFocus(target);
    else if (target.isConnected && target === submit)
      target.focus({ preventScroll: true });
    else if (target.isConnected && focoPerdido) target.focus();
  });

  function showFailure(error: unknown) {
    if (isCancellation(error)) return;
    if (error instanceof ApiError) {
      if (onFailure?.(error)) return;
      switch (error.reaction) {
        case 'session-expired':
        case 'session-active':
        case 'csrf':
        case 'access-denied':
          return;
        case 'invalid-fields': {
          const errors = error.erros;
          let hidden = errors.length === 0;
          for (const field of errors) {
            const name = fields.find((item) => item === field.campo);
            if (name)
              form.setError(name, {
                type: 'api',
                message: mensagens[field.codigo],
              });
            else hidden = true;
          }
          const first = fields.find((name) =>
            errors.some(({ campo }) => campo === name),
          );
          if (first) focus.current = first;
          if (hidden) setMessage('Confira os dados e tente de novo.');
          return;
        }
        case 'attempt-limit':
          if (error.retryAfter === 0) onWaitEnd?.();
          if (error.retryAfter && error.retryAfter > 0)
            wait.iniciar(error.retryAfter);
          else setLimitWithoutWait(true);
          return;
      }
    }
    setMessage(GENERIC_ERROR);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submission.current || submitDisabled) return;
    submission.current = true;
    setMessage(undefined);
    setLimitWithoutWait(false);
    onStart?.();
    const active = document.activeElement;
    const target =
      active instanceof HTMLElement && event.currentTarget.contains(active)
        ? active
        : null;

    void form
      .handleSubmit(
        async (data) => {
          const controller = new AbortController();
          pending.current = controller;
          focus.current = responseFocus ? responseFocus() : target;
          setBusy(true);
          try {
            await send(data, controller.signal);
          } catch (error) {
            if (!controller.signal.aborted) showFailure(error);
          } finally {
            pending.current = null;
            if (!controller.signal.aborted) setBusy(false);
          }
        },
        () => {
          const first = fields.find((name) => form.getFieldState(name).invalid);
          if (first) form.setFocus(first);
        },
      )(event)
      .finally(() => {
        submission.current = false;
      });
  }

  return {
    onSubmit,
    busy,
    locked,
    submitDisabled,
    seconds: wait.seconds,
    limitWithoutWait,
    message,
    setMessage,
    focusAfter: (name: Path<Input>) => {
      focus.current = name;
    },
  };
}
