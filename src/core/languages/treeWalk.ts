/** Minimal node surface needed for iterative tree-sitter traversal. */
export interface WalkableCursor {
  readonly nodeIsNamed: boolean;
  readonly nodeType: string;
  readonly currentNode: WalkableNode;
  gotoFirstChild(): boolean;
  gotoNextSibling(): boolean;
  gotoParent(): boolean;
  delete(): void;
}

export interface WalkableNode {
  type: string;
  namedChildren: readonly WalkableNode[];
  walk?(): WalkableCursor;
}

/**
 * Pre-order iterative traversal over a node and its named descendants.
 * Return `false` from `visit` to prune the current node's subtree.
 *
 * Uses `TreeCursor` when available to avoid per-level `namedChildren`
 * allocations and JS call-stack recursion, always deleting the cursor
 * in `finally`. Falls back to an explicit stack for plain mock nodes.
 */
export function walkNamed<T extends WalkableNode>(
  root: T,
  visit: (node: T) => boolean | void,
): void {
  if (typeof root.walk === 'function') {
    const cursor = root.walk();
    try {
      // Always visit root regardless of namedness (matches prior `walk(root)` semantics).
      let descend = visit(root) !== false;
      while (true) {
        if (descend && cursor.gotoFirstChild()) {
          if (cursor.nodeIsNamed) {
            descend = visit(cursor.currentNode as T) !== false;
          } else {
            descend = false;
          }
          continue;
        }
        let moved = false;
        while (cursor.gotoNextSibling()) {
          if (cursor.nodeIsNamed) {
            descend = visit(cursor.currentNode as T) !== false;
            moved = true;
            break;
          }
        }
        if (moved) continue;
        let found = false;
        while (cursor.gotoParent()) {
          while (cursor.gotoNextSibling()) {
            if (cursor.nodeIsNamed) {
              descend = visit(cursor.currentNode as T) !== false;
              found = true;
              break;
            }
          }
          if (found) break;
        }
        if (!found) break;
      }
    } finally {
      cursor.delete();
    }
    return;
  }

  const stack: T[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (visit(node) === false) continue;
    const children = node.namedChildren;
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push(children[i] as T);
    }
  }
}

/**
 * Push a node's named children onto an explicit LIFO stack in reverse order
 * so popping yields left-to-right pre-order traversal without recursion.
 */
export function pushNamedChildren<T extends WalkableNode>(
  stack: Array<{ node: T; state: string | null }>,
  node: T,
  state: string | null,
): void {
  const children = node.namedChildren;
  for (let i = children.length - 1; i >= 0; i--) {
    stack.push({ node: children[i] as T, state });
  }
}
