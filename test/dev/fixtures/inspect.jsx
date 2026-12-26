import { runView, useState } from '@lowtolerance/taf';

function Field({initial}) {
  const [value] = useState(initial);
  return <input password id="private-id" defaultValue={value} />;
}

function Form() {
  return <column>
    <Field key="private-key" initial="private-state" />
    <button>Private label</button>
  </column>;
}

export default function app(ui) {
  return runView(ui, () => <Form />);
}
