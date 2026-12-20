import { fireEvent, render } from '@testing-library/react';

import { useLongPress } from '@/hooks/useLongPress';

function setup() {
  const play = jest.fn();
  const menu = jest.fn();
  const action = jest.fn();
  function Card() {
    const handlers = useLongPress({ onClick: play, onLongPress: menu });
    return (
      <div data-testid='card' {...handlers}>
        <button onClick={action}>
          <span>收藏</span>
        </button>
      </div>
    );
  }
  const view = render(<Card />);
  return { ...view, card: view.getByTestId('card'), play, action, menu };
}

const point = (y = 100, x = 100) => ({ clientX: x, clientY: y });
const start = (el: Element) => fireEvent.touchStart(el, { touches: [point()] });
const end = (el: Element, y?: number) =>
  fireEvent.touchEnd(el, { touches: [], changedTouches: [point(y)] });

describe('card gestures', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses only the native click for a tap and keeps mouse and keyboard activation', () => {
    const { card, play } = setup();
    start(card);
    end(card, 102);
    expect(play).not.toHaveBeenCalled();
    fireEvent.click(card, { detail: 1 });
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.click(card);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it.each(['vertical', 'horizontal', 'end only', 'cancel', 'pinch', 'scroll'])(
    'rejects %s gestures, including a trailing click, then accepts a fresh tap',
    (mode) => {
      const { card, play, menu } = setup();
      start(card);
      if (mode === 'vertical')
        fireEvent.touchMove(card, { touches: [point(90)] });
      if (mode === 'horizontal')
        fireEvent.touchMove(card, { touches: [point(100, 120)] });
      if (mode === 'cancel') fireEvent.touchCancel(card);
      if (mode === 'pinch')
        fireEvent.touchStart(card, { touches: [point(), point(50)] });
      if (mode === 'scroll') document.body.scrollTop = 20;
      end(card, mode === 'end only' ? 146 : 100);
      document.body.scrollTop = 0;
      fireEvent.click(card, { detail: 1 });
      jest.advanceTimersByTime(550);
      expect(menu).not.toHaveBeenCalled();
      expect(play).not.toHaveBeenCalled();
      start(card);
      end(card);
      fireEvent.click(card, { detail: 1 });
      expect(play).toHaveBeenCalledTimes(1);
    }
  );

  it('does not play after long press or a nested action', () => {
    const { card, menu, play, action, getByText } = setup();
    start(card);
    jest.advanceTimersByTime(501);
    end(card);
    fireEvent.click(card, { detail: 1 });
    expect(menu).toHaveBeenCalledTimes(1);
    const child = getByText('收藏');
    start(child);
    end(child);
    fireEvent.click(child);
    expect(action).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
  });

  it('clears the long press timer when a virtualized row unmounts', () => {
    const { card, menu, unmount } = setup();
    start(card);
    unmount();
    jest.advanceTimersByTime(505);
    expect(menu).not.toHaveBeenCalled();
  });
});
