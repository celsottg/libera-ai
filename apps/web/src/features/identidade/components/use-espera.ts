import { useEffect, useRef, useState } from 'react';

export function useEspera(onEnd?: () => void) {
  const [deadline, setDeadline] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const callback = useRef(onEnd);

  useEffect(() => {
    callback.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    if (!deadline) return;
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      const left = Math.max(0, deadline - Date.now());
      setSeconds(Math.ceil(left / 1000));
      if (left > 0) timer = setTimeout(update, left % 1000 || 1000);
      else {
        setDeadline(0);
        callback.current?.();
      }
    }
    update();
    return () => clearTimeout(timer);
  }, [deadline]);

  function iniciar(segundos: number) {
    if (segundos <= 0) return;
    setSeconds(segundos);
    setDeadline(Date.now() + segundos * 1000);
  }

  return { seconds, iniciar };
}
