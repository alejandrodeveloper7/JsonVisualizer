using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.Serialization.Formatters.Binary;

[Serializable] public enum Difficulty { Easy, Normal, Hard }
[Serializable] public class Item { public int id; public string name; public int qty; }
[Serializable] public class SaveData {
  public string playerName = "Aria";
  public int level = 12;
  public float hp = 87.5f;
  public float speed = 0.1f;
  public double money = 1234.56;
  public bool alive = true;
  public long bigNumber = 9007199254740993L;
  public float[] position = { 1.5f, -2.25f, 0f };
  public List<Item> inventory = new List<Item>();
  public Dictionary<string, int> stats = new Dictionary<string, int> { { "str", 10 }, { "dex", 14 } };
  public DateTime saved = new DateTime(2024, 5, 1, 10, 30, 0, DateTimeKind.Utc).AddTicks(1234567);
  public Item equipped;
  public byte[] thumb = { 0, 1, 2, 255 };
  public Difficulty diff = Difficulty.Hard;
  public int[,] grid = { { 1, 2, 3 }, { 4, 5, 6 } };
  public string nullStr = null;
  public object[] mixed = { 1, "two", null, null, 3.5 };
  public string Title { get; set; } = "Héroe";
}
[Serializable] public class Collections {
  public List<string> names = new List<string> { "a", "b", "c" };
  public Dictionary<int, string> byId = new Dictionary<int, string> { { 1, "uno" }, { 2, "dos" } };
  public int[][] jagged = { new[] { 1 }, new[] { 2, 3 } };
  public decimal price = 19.99m;
  public char letter = 'ñ';
  public TimeSpan played = new TimeSpan(1, 2, 3, 4, 500);
  public string[] tags = { "x", null, "y" };
  public object boxed = 42;
  public Collections self;
}
class P {
  static void Main(string[] a) {
    var bf = new BinaryFormatter();
    var s = new SaveData();
    s.inventory.Add(new Item { id = 1, name = "sword", qty = 1 });
    s.inventory.Add(new Item { id = 2, name = "potion", qty = 5 });
    s.equipped = s.inventory[0];
    using (var f = File.Create(Path.Combine(a[0], "save.nrbf"))) bf.Serialize(f, s);
    var c = new Collections(); c.self = c;
    using (var f = File.Create(Path.Combine(a[0], "collections.nrbf"))) bf.Serialize(f, c);
  }
}
