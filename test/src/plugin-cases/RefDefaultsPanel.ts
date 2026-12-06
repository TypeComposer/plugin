import { Component, computed, ref } from "typecomposer";

type Profile = {
  name: string;
  score: number;
  active: boolean;
  tags: string[];
};

export class RefDefaultsPanel extends Component {
  count = ref<number>();
  profile = ref<Profile>();
  score = computed(() => this.count.value + 1);
}
