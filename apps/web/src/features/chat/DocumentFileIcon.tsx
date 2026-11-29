import { Icon } from '../../components/Icon';

/** Format marks identify the retained file, never its extraction capabilities. */
export function DocumentFileIcon({ name }: { name: string }) {
 const extension = name.split('.').pop()?.toLowerCase();
 const image = ['png','jpg','jpeg','tiff','tif'].includes(extension ?? '');
 return <span className="document-format-icon" data-format={extension === 'pdf' ? 'pdf' : undefined} aria-hidden="true"><Icon name={image ? 'image' : 'file'} size={20}/></span>;
}
