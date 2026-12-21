using System;
using System.Collections.Generic;
using System.IO;
using MessagePack;

[MessagePackObject(true)]
public class Item { public int Id { get; set; } public string Name { get; set; } public int Qty { get; set; } }
[MessagePackObject(true)]
public class Save {
  public string PlayerName { get; set; } = "Aria";
  public int Level { get; set; } = 12;
  public float Hp { get; set; } = 87.5f;
  public List<Item> Inventory { get; set; } = new List<Item>();
  public Dictionary<string, int> Stats { get; set; } = new Dictionary<string, int>();
}
class P {
  static void Main(string[] a) {
    var s = new Save();
    for (int i = 0; i < 200; i++) s.Inventory.Add(new Item { Id = i, Name = "item_" + (i % 7), Qty = i % 5 });
    s.Stats["str"] = 10; s.Stats["dex"] = 14;
    File.WriteAllBytes(Path.Combine(a[0], "save_lz4array.msgpack"), MessagePackSerializer.Serialize(s, MessagePackSerializerOptions.Standard.WithCompression(MessagePackCompression.Lz4BlockArray)));
    File.WriteAllBytes(Path.Combine(a[0], "save_lz4block.msgpack"), MessagePackSerializer.Serialize(s, MessagePackSerializerOptions.Standard.WithCompression(MessagePackCompression.Lz4Block)));
    File.WriteAllBytes(Path.Combine(a[0], "save_lz4plain.bin"), MessagePackSerializer.Serialize(s));
  }
}
