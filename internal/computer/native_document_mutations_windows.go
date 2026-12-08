//go:build windows && amd64

package computer

import (
	"context"
	"unsafe"

	ole "github.com/go-ole/go-ole"
)

func (driver *NativeWindows) ApplyDocumentText(ctx context.Context, binding ControlBinding, plan PreparedDocumentText) error {
	inventory, snapshot, err := driver.ReadDocument(ctx, binding)
	if err != nil {
		return err
	}
	before := plan.Preimage()
	if inventory.Active == nil || ValidateDocumentPrecondition(before, snapshot) != nil {
		return ErrDocumentChanged
	}
	tree, err := driver.documentTree(ctx, binding)
	if err != nil {
		return err
	}
	defer tree.close()
	editor := tree.elements[before.Binding.Editor]
	var activeTab documentNode
	for _, node := range tree.nodes {
		if node.key == before.Binding.Container {
			activeTab = node
		}
	}
	return applyUIADocumentText(ctx, editor, plan, func() error {
		if err := driver.checkTarget(true); err != nil {
			return err
		}
		// Revalidate live selection and ancestry, not a full application tree
		// for every 64-unit batch. This does not refresh the prepared identity.
		if tree.profile {
			current, e := driver.documentTree(ctx, binding)
			if e != nil {
				return e
			}
			defer current.close()
			if !sameDocumentTree(tree.nodes, current.nodes) || nativeHash(tree.commands) != nativeHash(current.commands) {
				return ErrDocumentChanged
			}
			return nil
		}
		return driver.checkDocumentRelation(editor, tree.elements[activeTab.key], activeTab, before.Binding.Editor)
	})
}

func (driver *NativeWindows) checkDocumentRelation(editor, tab *ole.IUnknown, expected documentNode, editorKey string) error {
	if editor == nil || tab == nil || !expected.tab || !expected.selected {
		return ErrDocumentChanged
	}
	id, err := runtimeIdentity(editor)
	if err != nil || id != editorKey {
		return ErrDocumentChanged
	}
	selected, group, err := uiaTabSelection(tab)
	if err != nil || !selected || group != expected.group {
		return ErrDocumentChanged
	}
	panes, err := uiaControlledPanes(tab)
	if err != nil || nativeHash(panes) != nativeHash(expected.controls) {
		return ErrDocumentChanged
	}
	allowed := map[string]bool{expected.key: true}
	for _, pane := range panes {
		allowed[pane] = true
	}
	var walker *ole.IUnknown
	if comCall(driver.automation, 14, uintptr(unsafe.Pointer(&walker))) != nil || walker == nil {
		return ErrDocumentUnavailable
	}
	defer walker.Release()
	editor.AddRef()
	current := editor
	matched := false
	for depth := 0; current != nil && depth < 64; depth++ {
		key, err := runtimeIdentity(current)
		if err != nil {
			current.Release()
			return err
		}
		if allowed[key] {
			matched = true
		}
		var parent *ole.IUnknown
		err = comCall(walker, 3, uintptr(unsafe.Pointer(current)), uintptr(unsafe.Pointer(&parent)))
		current.Release()
		if err != nil {
			if parent != nil {
				parent.Release()
			}
			return err
		}
		current = parent
	}
	if current != nil {
		current.Release()
		return ErrDocumentIncomplete
	}
	if !matched || !driver.withinTarget(editor) || !driver.withinTarget(tab) {
		return ErrDocumentChanged
	}
	return nil
}

func (driver *NativeWindows) ApplyDocumentLifecycle(ctx context.Context, binding ControlBinding, before DocumentInventory, op DocumentOperation) error {
	if op.Validate() != nil || (op.Kind != "select_document" && op.Kind != "create_document") {
		return ErrDocumentUnavailable
	}
	current, _, err := driver.ReadDocument(ctx, binding)
	if err != nil {
		return err
	}
	if !sameDocumentInventory(before, current) || driver.checkTarget(true) != nil {
		return ErrDocumentChanged
	}
	key := ""
	for _, doc := range current.Documents {
		if doc.ID == op.Document && doc.Capabilities.Select {
			key = doc.Container
		}
	}
	tree, err := driver.documentTree(ctx, binding)
	if err != nil {
		return err
	}
	defer tree.close()
	if op.Kind == "create_document" {
		for _, command := range before.Commands {
			if command.ID != op.Command {
				continue
			}
			for _, live := range tree.commands {
				if live != command {
					continue
				}
				element := tree.elements[live.Element]
				if element == nil || !driver.withinTarget(element) {
					return ErrDocumentChanged
				}
				p := pattern(element, 10000)
				if p == nil {
					return ErrDocumentUnavailable
				}
				defer p.Release()
				if err := ctx.Err(); err != nil {
					return err
				}
				if err := driver.checkTarget(true); err != nil {
					return err
				}
				return comCall(p, 3) // Invoke once; executor waits read-only for a distinct blank document.
			}
		}
		return ErrDocumentChanged
	}
	topology, err := resolveDocumentTopology(tree.nodes, true)
	if err != nil || current.Active == nil || topology.active != current.Active.Container || topology.editor != current.Active.Editor || len(topology.tabs) != len(current.Documents) {
		return ErrDocumentChanged
	}
	for _, tab := range topology.tabs {
		found := false
		for _, doc := range current.Documents {
			if doc.Container == tab.key && doc.Selected == tab.selected && doc.Capabilities.Select == tab.selectable {
				found = true
			}
		}
		if !found {
			return ErrDocumentChanged
		}
	}
	if key == "" || tree.elements[key] == nil {
		return ErrDocumentChanged
	}
	p := pattern(tree.elements[key], 10010)
	if p == nil {
		return ErrDocumentUnavailable
	}
	defer p.Release()
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := driver.checkTarget(true); err != nil {
		return err
	}
	return comCall(p, 3) // SelectionItem.Select once; executor verifies actual selection.
}
